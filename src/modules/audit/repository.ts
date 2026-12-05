import { and, count, desc, eq, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, type Database } from '@/db/client';
import { auditEvents, documents, folders, users } from '@/db/schema';
import { ForbiddenError, PAGE_SIZE, canManageUsers, listParams, pageOffset, type TenantContext } from '@/modules/shared/policy';
import { AUDIT_ENTITIES } from './labels';

export const auditListParams = listParams.omit({ q: true }).extend({
  entity: z.enum(AUDIT_ENTITIES).optional().catch(undefined),
  /** One document's trail: uploads, versions, reviews, metadata, access, views and downloads (DMS-FR-024). */
  document: z.uuid().optional().catch(undefined),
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
    async list(ctx: TenantContext, p: AuditListParams) {
      assertCanViewAudit(ctx);
      const filters: (SQL | undefined)[] = [eq(auditEvents.tenantId, ctx.tenantId)];
      if (p.entity) filters.push(eq(auditEvents.entityType, p.entity));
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
          .where(where).orderBy(desc(auditEvents.createdAt)).limit(PAGE_SIZE).offset(pageOffset(p.page)),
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
  };
}
