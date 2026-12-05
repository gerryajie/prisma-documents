import { and, desc, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { getDb, type Database } from '@/db/client';
import { categories, documentVersions, documents, notifications, users } from '@/db/schema';
import { msg } from '@/i18n/translate';
import { todayWib } from '@/lib/dates';
import { atLeast, seesEverything } from '@/modules/access/policy';
import { documentLoader } from '@/modules/documents/repository';
import { EXPIRY_REMINDER_DAYS, TRASH_DAYS } from '@/modules/documents/schema';
import { deleteObject, listObjects } from '@/modules/files/storage';
import { DomainError, ForbiddenError, NotFoundError, type TenantContext } from '@/modules/shared/policy';
import { audit } from '@/modules/shared/repository';

const DAY_MS = 86_400_000;
/** Uploads prepared but never saved are removed after a day (the browser may still be uploading a large file). */
const ORPHAN_AFTER_MS = DAY_MS;
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type DocRow = typeof documents.$inferSelect;

/**
 * Document lifecycle (DMS-FR-015/016): expiry reminders, archive, trash with a 30-day restore window, permanent
 * delete and housekeeping. There is no scheduler on the demo stack: reminders are created when their recipient opens
 * the app and the trash is emptied when an owner or admin opens it (both idempotent).
 */
export function lifecycleRepo(db: Database = getDb()) {
  const { loadAtLeast, load } = documentLoader(db);
  const label = (d: Pick<DocRow, 'number' | 'title'>) => ({ number: d.number, title: d.title });

  async function openStatus(tx: Tx | Database, ctx: TenantContext, id: string) {
    const [open] = await tx.select({ status: documentVersions.status }).from(documentVersions)
      .where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.documentId, id), inArray(documentVersions.status, ['draft', 'in_review']))).limit(1);
    return open?.status ?? null;
  }
  /** A document in the trash, for its owner and owner/admin only; others get NotFound. */
  async function loadTrashed(ctx: TenantContext, id: string) {
    const [doc] = await db.select().from(documents).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, id), isNotNull(documents.deletedAt))).limit(1);
    if (!doc || (!seesEverything(ctx) && doc.ownerId !== ctx.userId)) throw new NotFoundError(msg('dokumen'));
    return doc;
  }
  /** Deletes the document with its versions, texts, tags, grants, followers and notifications, then its files. */
  async function destroy(ctx: TenantContext, doc: DocRow, auto: boolean) {
    const keys = await db.transaction(async (tx) => {
      const [row] = await tx.select({ id: documents.id }).from(documents)
        .where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, doc.id), isNotNull(documents.deletedAt))).for('update');
      if (!row) return [];
      const files = await tx.selectDistinct({ key: documentVersions.storageKey }).from(documentVersions)
        .where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.documentId, doc.id)));
      await tx.update(documents).set({ currentVersionId: null }).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, doc.id)));
      await tx.delete(notifications).where(and(eq(notifications.tenantId, ctx.tenantId), eq(notifications.entityId, doc.id)));
      await tx.delete(documents).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, doc.id)));
      await audit(tx, ctx, 'document.purge', 'document', doc.id, { ...label(doc), ...(auto ? { auto: true, days: TRASH_DAYS } : {}) });
      return files.map((f) => f.key);
    });
    for (const key of keys) await deleteObject(key);
  }

  return {
    /**
     * DMS-FR-015: the caller's own effective documents expiring within 60 days get one reminder per threshold reached
     * (60, 30, 7 days; a document first seen at 5 days gets only the 7-day one). Idempotent through `dedupe_key`.
     */
    async ensureExpiryReminders(ctx: TenantContext, today = todayWib()) {
      const [far, mid, near] = EXPIRY_REMINDER_DAYS;
      const left = sql`(d.expiry_date - ${today}::date)`;
      await db.execute(sql`
        insert into notifications (tenant_id, user_id, kind, entity_type, entity_id, dedupe_key, details)
        select d.tenant_id, d.owner_id, 'expiry_reminder', 'document', d.id, 'expiry:' || d.id || ':' || d.expiry_date::text || ':' || r.days,
          jsonb_build_object('number', d.number, 'title', d.title, 'date', d.expiry_date::text, 'days', r.days)
        from documents d
        cross join lateral (select case when ${left} <= ${near} then ${near} when ${left} <= ${mid} then ${mid} else ${far} end as days) r
        where d.tenant_id = ${ctx.tenantId} and d.owner_id = ${ctx.userId} and d.deleted_at is null and d.archived_at is null
          and d.current_version_id is not null and d.expiry_date >= ${today}::date and ${left} <= ${far}
        on conflict (tenant_id, user_id, dedupe_key) where dedupe_key is not null do nothing`);
    },

    /** DMS-FR-016: an effective document without an open version is archived (Kelola); it stays readable but frozen. */
    async archive(ctx: TenantContext, id: string) {
      const { doc } = await loadAtLeast(ctx, id, 'manage');
      if (doc.archivedAt) throw new DomainError(msg('Dokumen ini sudah diarsipkan.'));
      if (!doc.currentVersionId) throw new DomainError(msg('Hanya dokumen yang berlaku yang dapat diarsipkan. Draf dapat langsung dihapus.'));
      await db.transaction(async (tx) => {
        await tx.select({ id: documents.id }).from(documents).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, id))).for('update');
        if (await openStatus(tx, ctx, id)) throw new DomainError(msg('Selesaikan atau buang draf dan tinjauan yang terbuka sebelum mengarsipkan.'));
        await tx.update(documents).set({ archivedAt: new Date(), updatedAt: new Date() }).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, id)));
        await audit(tx, ctx, 'document.archive', 'document', id, label(doc));
      });
    },

    async unarchive(ctx: TenantContext, id: string) {
      const { doc } = await loadAtLeast(ctx, id, 'manage');
      if (!doc.archivedAt) throw new DomainError(msg('Dokumen ini tidak diarsipkan.'));
      await db.transaction(async (tx) => {
        await tx.update(documents).set({ archivedAt: null, updatedAt: new Date() }).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, id)));
        await audit(tx, ctx, 'document.unarchive', 'document', id, label(doc));
      });
    },

    /**
     * DMS-FR-016: to the trash (Kelola or the document owner). An effective document must be archived first; a version
     * in review must be withdrawn first, so no reviewer is left with a hidden task.
     */
    async trash(ctx: TenantContext, id: string) {
      const { doc, level } = await load(ctx, id);
      if (!atLeast(level, 'manage') && doc.ownerId !== ctx.userId) throw new ForbiddenError(msg('Hanya pemilik dokumen atau yang punya hak Kelola yang dapat menghapusnya.'));
      if (doc.currentVersionId && !doc.archivedAt) throw new DomainError(msg('Dokumen yang berlaku harus diarsipkan dulu sebelum dihapus.'));
      await db.transaction(async (tx) => {
        const [row] = await tx.select({ id: documents.id }).from(documents)
          .where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, id), isNull(documents.deletedAt))).for('update');
        if (!row) throw new NotFoundError(msg('dokumen'));
        if (await openStatus(tx, ctx, id) === 'in_review') throw new DomainError(msg('Versi dokumen ini sedang ditinjau. Tarik kembali pengajuannya dulu.'));
        await tx.update(documents).set({ deletedAt: new Date(), deletedBy: ctx.userId }).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, id)));
        await audit(tx, ctx, 'document.trash', 'document', id, label(doc));
      });
      return { folderId: doc.folderId };
    },

    /** Back from the trash within 30 days, by the document owner, an admin or the owner (DMS-FR-016). */
    async restore(ctx: TenantContext, id: string, now = new Date()) {
      const doc = await loadTrashed(ctx, id);
      if (now.getTime() - doc.deletedAt!.getTime() > TRASH_DAYS * DAY_MS) throw new DomainError(msg('Masa pemulihan 30 hari sudah lewat.'));
      await db.transaction(async (tx) => {
        await tx.update(documents).set({ deletedAt: null, deletedBy: null, updatedAt: new Date() }).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, id)));
        await audit(tx, ctx, 'document.restore', 'document', id, label(doc));
      });
    },

    /** Permanent delete from the trash: owner or admin only. Files are removed from storage too. */
    async purge(ctx: TenantContext, id: string) {
      if (!seesEverything(ctx)) throw new ForbiddenError(msg('Hanya Pemilik atau Admin yang dapat menghapus permanen.'));
      await destroy(ctx, await loadTrashed(ctx, id), false);
    },

    /** The trash: everything for owner/admin, otherwise the caller's own documents. Newest first. */
    async trashList(ctx: TenantContext) {
      const by = alias(users, 'deleted_by');
      const owner = alias(users, 'owner');
      const rows = await db.select({
        id: documents.id, number: documents.number, title: documents.title, categoryName: categories.name, ownerId: documents.ownerId, ownerName: owner.name,
        deletedAt: documents.deletedAt, deletedByName: by.name,
      }).from(documents)
        .innerJoin(categories, and(eq(categories.tenantId, documents.tenantId), eq(categories.id, documents.categoryId)))
        .innerJoin(owner, and(eq(owner.tenantId, documents.tenantId), eq(owner.id, documents.ownerId)))
        .leftJoin(by, and(eq(by.tenantId, documents.tenantId), eq(by.id, documents.deletedBy)))
        .where(and(eq(documents.tenantId, ctx.tenantId), isNotNull(documents.deletedAt), seesEverything(ctx) ? undefined : eq(documents.ownerId, ctx.userId)))
        .orderBy(desc(documents.deletedAt)).limit(500);
      return rows.map((r) => ({ ...r, deletedAt: r.deletedAt!, purgeAt: new Date(r.deletedAt!.getTime() + TRASH_DAYS * DAY_MS), canPurge: seesEverything(ctx) }));
    },

    /**
     * Owner/admin housekeeping when the trash is opened: documents in the trash for more than 30 days are deleted
     * permanently (audited as automatic), and uploads older than a day that never became a version are removed.
     */
    async housekeeping(ctx: TenantContext, now = new Date()) {
      if (!seesEverything(ctx)) return { purged: 0, orphans: 0 };
      const expired = await db.select().from(documents)
        .where(and(eq(documents.tenantId, ctx.tenantId), isNotNull(documents.deletedAt), lt(documents.deletedAt, new Date(now.getTime() - TRASH_DAYS * DAY_MS))));
      for (const doc of expired) await destroy(ctx, doc, true);
      const objects = (await listObjects(ctx.tenantId)).filter((o) => now.getTime() - o.uploadedAt.getTime() > ORPHAN_AFTER_MS);
      let orphans = 0;
      for (let i = 0; i < objects.length; i += 500) {
        const chunk = objects.slice(i, i + 500);
        const used = new Set((await db.selectDistinct({ key: documentVersions.storageKey }).from(documentVersions)
          .where(and(eq(documentVersions.tenantId, ctx.tenantId), inArray(documentVersions.storageKey, chunk.map((o) => o.key))))).map((r) => r.key));
        for (const o of chunk) if (!used.has(o.key)) { await deleteObject(o.key); orphans++; }
      }
      return { purged: expired.length, orphans };
    },
  };
}
