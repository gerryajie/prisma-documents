import { and, eq, inArray, isNotNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { getDb, type Database } from '@/db/client';
import { documentGrants, documents, folderGrants, folders, users } from '@/db/schema';
import { msg } from '@/i18n/translate';
import { ForbiddenError, NotFoundError, type TenantContext } from '@/modules/shared/policy';
import { atLeast, folderLevels, seesEverything, type FolderNode, type Level, type Principal } from './policy';

export interface AccessScope {
  principal: Principal;
  /** Effective level per visible folder id (DMS-FR-012). */
  levels: Map<string, Level>;
  folders: Map<string, FolderNode & { name: string; depth: number }>;
  everything: boolean;
  level(folderId: string): Level | null;
  /** Throws NotFound when the folder is invisible (no existence leak) and Forbidden when visible but below `min`. */
  require(folderId: string, min: Level): Level;
}

/**
 * Loads the caller's access scope once per request: their current department (from the database, not the session),
 * the tenant's folders and the grants that name them or their department.
 */
export function accessRepo(db: Database = getDb()) {
  return {
    async scope(ctx: TenantContext): Promise<AccessScope> {
      const [me] = await db.select({ departmentId: users.departmentId, isActive: users.isActive }).from(users)
        .where(and(eq(users.tenantId, ctx.tenantId), eq(users.id, ctx.userId))).limit(1);
      const principal: Principal = { userId: ctx.userId, role: ctx.role, departmentId: me?.isActive ? me.departmentId : null };
      const folderRows = await db.select({ id: folders.id, parentId: folders.parentId, departmentId: folders.departmentId, name: folders.name, depth: folders.depth })
        .from(folders).where(eq(folders.tenantId, ctx.tenantId));
      const who: SQL[] = [eq(folderGrants.userId, ctx.userId)];
      if (principal.departmentId) who.push(eq(folderGrants.departmentId, principal.departmentId));
      const grantRows = seesEverything(principal) || !me?.isActive ? [] : await db.select({
        folderId: folderGrants.folderId, departmentId: folderGrants.departmentId, userId: folderGrants.userId, level: folderGrants.level,
      }).from(folderGrants).where(and(eq(folderGrants.tenantId, ctx.tenantId), or(...who)));
      const levels = me?.isActive ? folderLevels(principal, folderRows, grantRows) : new Map<string, Level>();
      const byId = new Map(folderRows.map((f) => [f.id, f]));
      return {
        principal, levels, folders: byId, everything: seesEverything(principal),
        level: (id) => levels.get(id) ?? null,
        require(id, min) {
          const level = levels.get(id);
          if (!level) throw new NotFoundError(msg('folder'));
          if (!atLeast(level, min)) throw new ForbiddenError(msg('Akses Anda ke folder ini tidak cukup untuk tindakan ini.'));
          return level;
        },
      };
    },
  };
}

/**
 * SQL filter for documents the scope may see: the same rules as `documentLevel` (DMS-NFR-003). Lists, search and
 * counts use this; single-document pages use `documentLevel` on the loaded row. Both are covered by the same tests.
 */
export function visibleDocumentsSql(scope: AccessScope): SQL {
  if (scope.everything) return sql`true`;
  const ids = (min: Level) => [...scope.levels].filter(([, l]) => atLeast(l, min)).map(([id]) => id);
  const view = ids('view'), contribute = ids('contribute');
  const me = scope.principal.userId;
  const effective = isNotNull(documents.currentVersionId);
  const inContribute = contribute.length ? inArray(documents.folderId, contribute) : sql`false`;
  const parts: SQL[] = [
    eq(documents.ownerId, me),
    and(sql`exists (select 1 from ${documentGrants} g where g.tenant_id = ${documents.tenantId} and g.document_id = ${documents.id} and g.user_id = ${me})`, or(effective, inContribute))!,
  ];
  if (contribute.length) parts.push(and(ne(documents.confidentiality, 'confidential'), inContribute)!);
  if (view.length) parts.push(and(eq(documents.confidentiality, 'internal'), inArray(documents.folderId, view), effective)!);
  return or(...parts)!;
}
