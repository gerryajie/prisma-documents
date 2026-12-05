import { and, asc, count, desc, eq, gte, like, lte, notInArray, notLike, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, type Database } from '@/db/client';
import { auditEvents, documents, folders, users } from '@/db/schema';
import { ForbiddenError, PAGE_SIZE, canManageUsers, listParams, type TenantContext } from '@/modules/shared/policy';
import { AUDIT_ENTITIES, AUDIT_GROUPS, AUDIT_GROUP_ACTIONS } from './labels';

export const auditListParams = listParams.omit({ q: true }).extend({
  entity: z.enum(AUDIT_ENTITIES).optional().catch(undefined),
  /** One document's trail: uploads, versions, reviews, metadata, access, views and downloads (DMS-FR-024). */
  document: z.uuid().optional().catch(undefined),
  group: z.enum(AUDIT_GROUPS).optional().catch(undefined),
  actor: z.uuid().optional().catch(undefined),
  /** Days in Asia/Jakarta, inclusive. */
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
});
export type AuditListParams = z.infer<typeof auditListParams>;

/** DMS-FR-024: audit log is visible to owner/admin only (server-side check, not just the nav). */
export function assertCanViewAudit(ctx: TenantContext): void {
  if (!canManageUsers(ctx)) throw new ForbiddenError();
}

/** Audit log reader. Every query is scoped by ctx.tenantId; rows link to the live document or folder when it still exists. */
export function auditRepo(db: Database = getDb()) {
  const doc = and(eq(auditEvents.entityType, 'document'), eq(documents.tenantId, auditEvents.tenantId), eq(documents.id, auditEvents.entityId));
  const folder = and(eq(auditEvents.entityType, 'folder'), eq(folders.tenantId, auditEvents.tenantId), eq(folders.id, auditEvents.entityId));

  return {
    /** `changesOnly` leaves out previews, downloads, comparisons and AI use (the document page's short activity list). */
    async list(ctx: TenantContext, p: AuditListParams, pageSize = PAGE_SIZE, opts: { changesOnly?: boolean } = {}) {
      assertCanViewAudit(ctx);
      const filters: (SQL | undefined)[] = [eq(auditEvents.tenantId, ctx.tenantId)];
      if (opts.changesOnly) filters.push(notInArray(auditEvents.action, AUDIT_GROUP_ACTIONS.read), notLike(auditEvents.action, 'document.ai_%'));
      if (p.entity) filters.push(eq(auditEvents.entityType, p.entity));
      if (p.group) filters.push(or(...AUDIT_GROUP_ACTIONS[p.group].map((a) => like(auditEvents.action, a))));
      if (p.actor) filters.push(eq(auditEvents.actorId, p.actor));
      const day = sql`(${auditEvents.createdAt} at time zone 'Asia/Jakarta')::date`;
      if (p.from) filters.push(gte(day, p.from));
      if (p.to) filters.push(lte(day, p.to));
      let document: { id: string; number: string; title: string } | null = null;
      if (p.document) {
        [document = null] = await db.select({ id: documents.id, number: documents.number, title: documents.title }).from(documents)
          .where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.id, p.document))).limit(1);
        filters.push(document ? and(eq(auditEvents.entityType, 'document'), eq(auditEvents.entityId, document.id)) : sql`false`);
      }
      const where = and(...filters);
      const [rows, [total]] = await Promise.all([
        db.select({
          id: auditEvents.id, action: auditEvents.action, entityType: auditEvents.entityType, entityId: auditEvents.entityId,
          details: auditEvents.details, createdAt: auditEvents.createdAt, actorName: users.name,
          documentId: documents.id, documentNumber: documents.number, documentTitle: documents.title, documentDeleted: documents.deletedAt,
          folderId: folders.id, folderName: folders.name,
        }).from(auditEvents)
          .leftJoin(users, and(eq(users.tenantId, auditEvents.tenantId), eq(users.id, auditEvents.actorId)))
          .leftJoin(documents, doc)
          .leftJoin(folders, folder)
          .where(where).orderBy(desc(auditEvents.createdAt)).limit(pageSize).offset((p.page - 1) * pageSize),
        db.select({ n: count() }).from(auditEvents).where(where),
      ]);
      return {
        document,
        rows: rows.map(({ documentId, documentNumber, documentTitle, documentDeleted, folderId, folderName, ...r }) => ({
          ...r,
          liveLabel: documentNumber ? `${documentNumber} · ${documentTitle}` : folderName ?? null,
          /** Where the record lives now; null when deleted or without a page. */
          href: documentId ? (documentDeleted ? '/trash' : `/documents/${documentId}`) : folderId ? `/folders/${folderId}`
            : r.entityType === 'user' ? '/settings/users' : r.entityType === 'tenant' ? '/settings/organization' : null,
        })),
        total: total?.n ?? 0,
      };
    },

    /** People who can appear as actors (the filter's choices), including deactivated users. */
    async actorOptions(ctx: TenantContext) {
      assertCanViewAudit(ctx);
      return db.select({ id: users.id, name: users.name }).from(users).where(eq(users.tenantId, ctx.tenantId)).orderBy(asc(users.name));
    },
  };
}
