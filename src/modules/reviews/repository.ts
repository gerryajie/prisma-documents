import { and, asc, count, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { getDb, type Database } from '@/db/client';
import { documentFollowers, documentVersions, documents, users } from '@/db/schema';
import { msg } from '@/i18n/translate';
import { atLeast, seesEverything, versionVisible } from '@/modules/access/policy';
import { accessRepo, visibleDocumentsSql } from '@/modules/access/repository';
import { notify, type NewNotification } from '@/modules/notifications/repository';
import { DomainError, ForbiddenError, NotFoundError, type TenantContext } from '@/modules/shared/policy';
import { audit } from '@/modules/shared/repository';
import { documentLoader } from '@/modules/documents/repository';

type Version = typeof documentVersions.$inferSelect;
type Doc = typeof documents.$inferSelect;
const REVIEWER_ROLES = ['owner', 'admin', 'manager'] as const;

/**
 * DMS-FR-011/018/019/020: one reviewer decides each submitted version. Draf → Ditinjau (submitted to a named reviewer
 * with Kelola on the document, never its uploader) → Berlaku (the previous effective version becomes Digantikan) or
 * Ditolak (reason required; work continues with a new or restored draft). Notifications go only to users who may
 * see the document (DMS-NFR-003).
 */
export function reviewRepo(db: Database = getDb()) {
  const docs = documentLoader(db);

  async function loadVersion(ctx: TenantContext, versionId: string) {
    const [v] = await db.select().from(documentVersions).where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.id, versionId))).limit(1);
    if (!v) throw new NotFoundError(msg('versi'));
    const { doc, level } = await docs.load(ctx, v.documentId);
    if (!versionVisible(level, v, ctx.userId)) throw new NotFoundError(msg('versi'));
    return { v, doc, level };
  }

  /** Users who may review this version: owner/admin/manager role, active, Kelola on the document, not the uploader. */
  async function eligible(ctx: TenantContext, doc: Doc, v: Pick<Version, 'uploadedBy'>) {
    const candidates = await db.select({ id: users.id, name: users.name, role: users.role, departmentId: users.departmentId }).from(users)
      .where(and(eq(users.tenantId, ctx.tenantId), eq(users.isActive, true), inArray(users.role, [...REVIEWER_ROLES]))).orderBy(asc(users.name));
    const out: typeof candidates = [];
    for (const u of candidates) if (u.id !== v.uploadedBy && atLeast(await docs.levelOf(ctx.tenantId, u.id, doc), 'manage')) out.push(u);
    return out;
  }
  async function requireEligible(ctx: TenantContext, doc: Doc, v: Version, reviewerId: string) {
    const r = (await eligible(ctx, doc, v)).find((u) => u.id === reviewerId);
    if (!r) throw new DomainError(msg('Pilih peninjau yang punya hak Kelola atas dokumen ini dan bukan pengunggah versinya.'));
    return r;
  }
  /** Keeps only recipients who may see the document (and this version) right now. */
  async function visibleTo(ctx: TenantContext, doc: Doc, v: Version, rows: NewNotification[]) {
    const out: NewNotification[] = [];
    for (const r of rows) {
      const level = await docs.levelOf(ctx.tenantId, r.userId, doc);
      if (level && versionVisible(level, v, r.userId)) out.push(r);
    }
    return out;
  }
  const label = (doc: Doc, v: Version) => ({ number: doc.number, title: doc.title, version: v.versionNo });

  return {
    /** Reviewer choices for a draft; the default is the manager of the document's department when eligible. */
    async reviewerOptions(ctx: TenantContext, versionId: string) {
      const { v, doc } = await loadVersion(ctx, versionId);
      const list = await eligible(ctx, doc, v);
      const preferred = list.find((u) => u.role === 'manager' && doc.departmentId && u.departmentId === doc.departmentId) ?? list.find((u) => u.role === 'manager') ?? list[0];
      return list.map((u) => ({ id: u.id, name: u.name, role: u.role, isDefault: u.id === preferred?.id }));
    },

    /** Draf → Ditinjau: by the uploader or Kelola, to one eligible reviewer, who is notified. */
    async submit(ctx: TenantContext, versionId: string, reviewerId: string) {
      const { v, doc, level } = await loadVersion(ctx, versionId);
      if (!atLeast(level, 'contribute') || (v.uploadedBy !== ctx.userId && !atLeast(level, 'manage'))) throw new ForbiddenError(msg('Hanya pengunggah draf atau yang punya hak Kelola yang dapat mengajukannya.'));
      if (v.status !== 'draft') throw new DomainError(msg('Hanya draf yang dapat diajukan untuk ditinjau.'));
      const reviewer = await requireEligible(ctx, doc, v, reviewerId);
      await db.transaction(async (tx) => {
        const [row] = await tx.update(documentVersions).set({ status: 'in_review', submittedAt: new Date(), submittedBy: ctx.userId, reviewerId })
          .where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.id, v.id), eq(documentVersions.status, 'draft'))).returning({ id: documentVersions.id });
        if (!row) throw new DomainError(msg('Status versi sudah berubah. Muat ulang halaman.'));
        await audit(tx, ctx, 'document.submit', 'document', doc.id, { ...label(doc, v), reviewer: reviewer.name });
        await notify(tx, ctx, [{ userId: reviewerId, kind: 'review_requested', entityType: 'document', entityId: doc.id, details: label(doc, v) }]);
      });
    },

    /** Ditinjau → Draf: the submitter or the uploader takes the version back (e.g. to replace it). */
    async withdraw(ctx: TenantContext, versionId: string) {
      const { v, doc } = await loadVersion(ctx, versionId);
      if (v.status !== 'in_review') throw new DomainError(msg('Versi ini tidak sedang ditinjau.'));
      if (v.submittedBy !== ctx.userId && v.uploadedBy !== ctx.userId) throw new ForbiddenError(msg('Hanya pengaju atau pengunggah yang dapat menarik kembali pengajuan.'));
      await db.transaction(async (tx) => {
        const [row] = await tx.update(documentVersions).set({ status: 'draft', submittedAt: null, submittedBy: null, reviewerId: null })
          .where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.id, v.id), eq(documentVersions.status, 'in_review'))).returning({ id: documentVersions.id });
        if (!row) throw new DomainError(msg('Status versi sudah berubah. Muat ulang halaman.'));
        await audit(tx, ctx, 'document.withdraw', 'document', doc.id, label(doc, v));
      });
    },

    /** Owner/admin hand a pending review to another eligible reviewer (e.g. the first one is away). */
    async reassign(ctx: TenantContext, versionId: string, reviewerId: string) {
      if (!seesEverything(ctx)) throw new ForbiddenError(msg('Hanya Pemilik atau Admin yang dapat mengganti peninjau.'));
      const { v, doc } = await loadVersion(ctx, versionId);
      if (v.status !== 'in_review') throw new DomainError(msg('Versi ini tidak sedang ditinjau.'));
      if (v.reviewerId === reviewerId) return;
      const reviewer = await requireEligible(ctx, doc, v, reviewerId);
      await db.transaction(async (tx) => {
        await tx.update(documentVersions).set({ reviewerId }).where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.id, v.id), eq(documentVersions.status, 'in_review')));
        await audit(tx, ctx, 'document.reviewer_change', 'document', doc.id, { ...label(doc, v), reviewer: reviewer.name });
        await notify(tx, ctx, [{ userId: reviewerId, kind: 'review_requested', entityType: 'document', entityId: doc.id, details: label(doc, v) }]);
      });
    },

    /**
     * Ditinjau → Berlaku by the assigned reviewer (who must still have Kelola): the previous effective version becomes
     * Digantikan. The uploader and submitter hear "approved", the document owner and followers "version N in force".
     */
    async approve(ctx: TenantContext, versionId: string, note: string | null) {
      const { v, doc, level } = await loadVersion(ctx, versionId);
      if (v.status !== 'in_review') throw new DomainError(msg('Versi ini tidak sedang ditinjau.'));
      if (v.reviewerId !== ctx.userId || !atLeast(level, 'manage')) throw new ForbiddenError(msg('Hanya peninjau yang ditunjuk yang dapat memutuskan versi ini.'));
      const followers = await db.select({ userId: documentFollowers.userId }).from(documentFollowers)
        .where(and(eq(documentFollowers.tenantId, ctx.tenantId), eq(documentFollowers.documentId, doc.id)));
      const approved = [v.uploadedBy, v.submittedBy].filter((x): x is string => !!x);
      const recipients = await visibleTo(ctx, doc, { ...v, status: 'approved' }, [
        ...approved.map((userId) => ({ userId, kind: 'version_approved' as const, entityType: 'document', entityId: doc.id, details: label(doc, v) })),
        ...[doc.ownerId, ...followers.map((f) => f.userId)].filter((u) => !approved.includes(u))
          .map((userId) => ({ userId, kind: 'new_version' as const, entityType: 'document', entityId: doc.id, details: label(doc, v) })),
      ]);
      await db.transaction(async (tx) => {
        await tx.select({ id: documents.id }).from(documents).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, doc.id))).for('update');
        const [row] = await tx.update(documentVersions).set({ status: 'approved', decidedBy: ctx.userId, decidedAt: new Date(), decisionNote: note })
          .where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.id, v.id), eq(documentVersions.status, 'in_review'))).returning({ id: documentVersions.id });
        if (!row) throw new DomainError(msg('Status versi sudah berubah. Muat ulang halaman.'));
        await tx.update(documentVersions).set({ status: 'superseded' })
          .where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.documentId, doc.id), eq(documentVersions.status, 'approved'), sql`${documentVersions.id} <> ${v.id}`));
        await tx.update(documents).set({ currentVersionId: v.id, updatedAt: new Date() }).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, doc.id)));
        await audit(tx, ctx, 'document.approve', 'document', doc.id, { ...label(doc, v), fileName: v.fileName, reason: note });
        await notify(tx, ctx, recipients);
      });
    },

    /** Ditinjau → Ditolak by the assigned reviewer, with a required reason sent to the uploader and submitter. */
    async reject(ctx: TenantContext, versionId: string, reason: string) {
      const { v, doc, level } = await loadVersion(ctx, versionId);
      if (v.status !== 'in_review') throw new DomainError(msg('Versi ini tidak sedang ditinjau.'));
      if (v.reviewerId !== ctx.userId || !atLeast(level, 'manage')) throw new ForbiddenError(msg('Hanya peninjau yang ditunjuk yang dapat memutuskan versi ini.'));
      const recipients = await visibleTo(ctx, doc, v, [v.uploadedBy, v.submittedBy].filter((x): x is string => !!x)
        .map((userId) => ({ userId, kind: 'version_rejected' as const, entityType: 'document', entityId: doc.id, details: { ...label(doc, v), note: reason } })));
      await db.transaction(async (tx) => {
        const [row] = await tx.update(documentVersions).set({ status: 'rejected', decidedBy: ctx.userId, decidedAt: new Date(), decisionNote: reason })
          .where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.id, v.id), eq(documentVersions.status, 'in_review'))).returning({ id: documentVersions.id });
        if (!row) throw new DomainError(msg('Status versi sudah berubah. Muat ulang halaman.'));
        await tx.update(documents).set({ updatedAt: new Date() }).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, doc.id)));
        await audit(tx, ctx, 'document.reject', 'document', doc.id, { ...label(doc, v), reason });
        await notify(tx, ctx, recipients);
      });
    },

    /** DMS-FR-018 "Tinjauan saya": versions waiting for the caller's decision, oldest first. */
    async queue(ctx: TenantContext) {
      const scope = await accessRepo(db).scope(ctx);
      const submitter = alias(users, 'submitter');
      return db.select({
        versionId: documentVersions.id, versionNo: documentVersions.versionNo, fileName: documentVersions.fileName, changeNote: documentVersions.changeNote,
        submittedAt: documentVersions.submittedAt, submitterName: submitter.name, documentId: documents.id, number: documents.number, title: documents.title,
        confidentiality: documents.confidentiality, isNew: sql<boolean>`${documents.currentVersionId} is null`,
      }).from(documentVersions)
        .innerJoin(documents, and(eq(documents.tenantId, documentVersions.tenantId), eq(documents.id, documentVersions.documentId)))
        .leftJoin(submitter, and(eq(submitter.tenantId, documentVersions.tenantId), eq(submitter.id, documentVersions.submittedBy)))
        .where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.status, 'in_review'), eq(documentVersions.reviewerId, ctx.userId),
          isNull(documents.deletedAt), visibleDocumentsSql(scope)))
        .orderBy(asc(documentVersions.submittedAt)).limit(200);
    },

    /** Badge count for the navigation (cheap: no access scope; the page applies the policy). */
    async pendingCount(ctx: TenantContext): Promise<number> {
      if (ctx.role === 'staff') return 0;
      const [r] = await db.select({ n: count() }).from(documentVersions)
        .innerJoin(documents, and(eq(documents.tenantId, documentVersions.tenantId), eq(documents.id, documentVersions.documentId)))
        .where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.status, 'in_review'), eq(documentVersions.reviewerId, ctx.userId), isNull(documents.deletedAt)));
      return r?.n ?? 0;
    },

    /** Versions the caller submitted that are still waiting (shown under the queue). */
    async mySubmissions(ctx: TenantContext) {
      const reviewer = alias(users, 'reviewer');
      const scope = await accessRepo(db).scope(ctx);
      return db.select({
        versionId: documentVersions.id, versionNo: documentVersions.versionNo, submittedAt: documentVersions.submittedAt, reviewerName: reviewer.name,
        documentId: documents.id, number: documents.number, title: documents.title,
      }).from(documentVersions)
        .innerJoin(documents, and(eq(documents.tenantId, documentVersions.tenantId), eq(documents.id, documentVersions.documentId)))
        .leftJoin(reviewer, and(eq(reviewer.tenantId, documentVersions.tenantId), eq(reviewer.id, documentVersions.reviewerId)))
        .where(and(eq(documentVersions.tenantId, ctx.tenantId), eq(documentVersions.status, 'in_review'), eq(documentVersions.submittedBy, ctx.userId),
          isNull(documents.deletedAt), visibleDocumentsSql(scope)))
        .orderBy(desc(documentVersions.submittedAt)).limit(100);
    },

    /** DMS-FR-020: follow or unfollow a document the caller can see. */
    async setFollowing(ctx: TenantContext, documentId: string, on: boolean) {
      const { doc } = await docs.load(ctx, documentId);
      if (on) await db.insert(documentFollowers).values({ tenantId: ctx.tenantId, documentId: doc.id, userId: ctx.userId }).onConflictDoNothing();
      else await db.delete(documentFollowers).where(and(eq(documentFollowers.tenantId, ctx.tenantId), eq(documentFollowers.documentId, doc.id), eq(documentFollowers.userId, ctx.userId)));
    },
  };
}
