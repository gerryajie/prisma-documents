import { and, asc, count, eq, inArray } from 'drizzle-orm';
import { getDb, type Database } from '@/db/client';
import { departments, documents, folderGrants, folders, users } from '@/db/schema';
import { msg } from '@/i18n/translate';
import { accessRepo, type AccessScope } from '@/modules/access/repository';
import { visibleParent, type Level } from '@/modules/access/policy';
import { DomainError, ForbiddenError, NotFoundError, assertAdmin, isUniqueViolation, type TenantContext } from '@/modules/shared/policy';
import { audit } from '@/modules/shared/repository';
import { MAX_DEPTH, type FolderInput, type GrantInput } from './schema';

export interface FolderTreeNode { id: string; name: string; parentId: string | null; level: Level; departmentName: string | null }
export interface GrantRow { id: string; kind: 'department' | 'user'; principalId: string; name: string; level: Level; folderId: string; folderName: string }

const duplicateName = (err: unknown) => {
  if (isUniqueViolation(err)) throw new DomainError(msg('Nama folder sudah dipakai di lokasi ini.'));
  throw err;
};

/**
 * Folders and their access rules (DMS-FR-005, DMS-FR-012). Every read and write goes through the caller's access
 * scope (`accessRepo`); folders the caller cannot see behave as if they did not exist.
 */
export function foldersRepo(db: Database = getDb()) {
  const access = accessRepo(db);

  async function departmentNames(ctx: TenantContext) {
    const rows = await db.select({ id: departments.id, name: departments.name }).from(departments).where(eq(departments.tenantId, ctx.tenantId));
    return new Map(rows.map((r) => [r.id, r.name]));
  }
  async function assertDepartment(ctx: TenantContext, scope: AccessScope, departmentId: string | null | undefined) {
    if (!departmentId) return;
    if (!scope.everything && departmentId !== scope.principal.departmentId) throw new ForbiddenError(msg('Anda hanya dapat memilih departemen Anda sendiri.'));
    if (!(await departmentNames(ctx)).has(departmentId)) throw new NotFoundError(msg('departemen'));
  }
  /** Ids of the folder and all its descendants. */
  function subtree(scope: AccessScope, id: string): string[] {
    const out = [id];
    for (let i = 0; i < out.length; i++) for (const f of scope.folders.values()) if (f.parentId === out[i]) out.push(f.id);
    return out;
  }

  return {
    /** Visible folders; a folder whose parent is hidden is shown as a root (no hidden names leak). */
    async tree(ctx: TenantContext): Promise<FolderTreeNode[]> {
      const scope = await access.scope(ctx);
      const names = await departmentNames(ctx);
      return [...scope.levels].map(([id, level]) => {
        const f = scope.folders.get(id)!;
        return { id, name: f.name, parentId: visibleParent(f, scope.folders, scope.levels), level, departmentName: f.departmentId ? names.get(f.departmentId) ?? null : null };
      }).sort((a, b) => a.name.localeCompare(b.name, 'id'));
    },

    async get(ctx: TenantContext, id: string) {
      const scope = await access.scope(ctx);
      const level = scope.require(id, 'view');
      const names = await departmentNames(ctx);
      const f = scope.folders.get(id)!;
      const crumbs: { id: string; name: string }[] = [];
      for (let p = f.parentId; p; p = scope.folders.get(p)?.parentId ?? null) {
        if (scope.levels.has(p)) crumbs.unshift({ id: p, name: scope.folders.get(p)!.name });
      }
      const children = [...scope.levels.keys()].map((cid) => scope.folders.get(cid)!).filter((c) => visibleParent(c, scope.folders, scope.levels) === id)
        .map((c) => ({ id: c.id, name: c.name, level: scope.levels.get(c.id)!, departmentName: c.departmentId ? names.get(c.departmentId) ?? null : null }))
        .sort((a, b) => a.name.localeCompare(b.name, 'id'));
      // Owning department along the path (DMS-D-010): the nearest folder with a department set.
      let owner: string | null = null;
      for (let p: string | null = id; p && !owner; p = scope.folders.get(p)?.parentId ?? null) owner = scope.folders.get(p)?.departmentId ?? null;
      return {
        id, name: f.name, depth: f.depth, parentId: f.parentId, departmentId: f.departmentId, level, crumbs, children,
        departmentName: f.departmentId ? names.get(f.departmentId) ?? null : null,
        owningDepartment: owner ? names.get(owner) ?? null : null,
        canCreateRoot: scope.everything, canMoveToRoot: scope.everything, canChangeDepartment: scope.everything, myDepartmentId: scope.principal.departmentId,
      };
    },

    /** Direct grants on the folder and grants inherited from its ancestors (manage level only). */
    async grants(ctx: TenantContext, id: string): Promise<{ direct: GrantRow[]; inherited: GrantRow[] }> {
      const scope = await access.scope(ctx);
      scope.require(id, 'manage');
      const path: string[] = [];
      for (let p: string | null = id; p; p = scope.folders.get(p)?.parentId ?? null) path.push(p);
      const rows = await db.select({
        id: folderGrants.id, folderId: folderGrants.folderId, departmentId: folderGrants.departmentId, userId: folderGrants.userId, level: folderGrants.level,
        departmentName: departments.name, userName: users.name,
      }).from(folderGrants)
        .leftJoin(departments, and(eq(departments.tenantId, folderGrants.tenantId), eq(departments.id, folderGrants.departmentId)))
        .leftJoin(users, and(eq(users.tenantId, folderGrants.tenantId), eq(users.id, folderGrants.userId)))
        .where(and(eq(folderGrants.tenantId, ctx.tenantId), inArray(folderGrants.folderId, path)));
      const mapped = rows.map((r): GrantRow => ({
        id: r.id, kind: r.departmentId ? 'department' : 'user', principalId: (r.departmentId ?? r.userId)!, name: (r.departmentName ?? r.userName) ?? '',
        level: r.level, folderId: r.folderId, folderName: scope.folders.get(r.folderId)?.name ?? '',
      })).sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, 'id'));
      return { direct: mapped.filter((g) => g.folderId === id), inherited: mapped.filter((g) => g.folderId !== id) };
    },

    /** Departments and active users that can receive a grant. */
    async principalOptions(ctx: TenantContext) {
      const [deps, people] = await Promise.all([
        db.select({ id: departments.id, name: departments.name }).from(departments).where(eq(departments.tenantId, ctx.tenantId)).orderBy(asc(departments.name)),
        db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.tenantId, ctx.tenantId), eq(users.isActive, true))).orderBy(asc(users.name)),
      ]);
      return { departments: deps, users: people };
    },

    async create(ctx: TenantContext, parentId: string | null, input: FolderInput) {
      const scope = await access.scope(ctx);
      let depth = 1;
      if (parentId) {
        scope.require(parentId, 'manage');
        depth = scope.folders.get(parentId)!.depth + 1;
        if (depth > MAX_DEPTH) throw new DomainError(msg('Folder paling dalam 5 tingkat.'));
      } else assertAdmin(ctx);
      await assertDepartment(ctx, scope, input.departmentId);
      return db.transaction(async (tx) => {
        const [row] = await tx.insert(folders).values({
          tenantId: ctx.tenantId, parentId, depth, name: input.name, departmentId: input.departmentId ?? null, createdBy: ctx.userId,
        }).returning({ id: folders.id, name: folders.name });
        await audit(tx, ctx, 'folder.create', 'folder', row!.id, { name: row!.name, parent: parentId ? scope.folders.get(parentId)!.name : null });
        return row!;
      }).catch(duplicateName);
    },

    /** Rename (manage); the owning department changes only by owner/admin (`departmentId` undefined = unchanged). */
    async update(ctx: TenantContext, id: string, input: FolderInput) {
      const scope = await access.scope(ctx);
      scope.require(id, 'manage');
      const f = scope.folders.get(id)!;
      const departmentChanged = input.departmentId !== undefined && input.departmentId !== f.departmentId;
      if (departmentChanged) { assertAdmin(ctx); await assertDepartment(ctx, scope, input.departmentId); }
      if (input.name === f.name && !departmentChanged) return;
      const names = await departmentNames(ctx);
      await db.transaction(async (tx) => {
        await tx.update(folders).set({ name: input.name, ...(departmentChanged ? { departmentId: input.departmentId ?? null } : {}), updatedAt: new Date() })
          .where(and(eq(folders.tenantId, ctx.tenantId), eq(folders.id, id)));
        if (input.name !== f.name) await audit(tx, ctx, 'folder.rename', 'folder', id, { name: input.name, from: f.name, to: input.name });
        if (departmentChanged) {
          await audit(tx, ctx, 'folder.department_change', 'folder', id, {
            name: input.name, from: f.departmentId ? names.get(f.departmentId) ?? null : null, to: input.departmentId ? names.get(input.departmentId) ?? null : null,
          });
        }
      }).catch(duplicateName);
    },

    /** Move with its subfolders: manage on the folder and the destination (root: owner/admin), no cycles, depth ≤ 5. */
    async move(ctx: TenantContext, id: string, parentId: string | null) {
      const scope = await access.scope(ctx);
      scope.require(id, 'manage');
      const f = scope.folders.get(id)!;
      if (f.parentId === parentId) return;
      if (parentId) scope.require(parentId, 'manage'); else assertAdmin(ctx);
      const ids = subtree(scope, id);
      if (parentId && ids.includes(parentId)) throw new DomainError(msg('Folder tidak bisa dipindah ke dalam dirinya sendiri atau subfoldernya.'));
      const newDepth = parentId ? scope.folders.get(parentId)!.depth + 1 : 1;
      const height = Math.max(...ids.map((x) => scope.folders.get(x)!.depth)) - f.depth;
      if (newDepth + height > MAX_DEPTH) throw new DomainError(msg('Folder paling dalam 5 tingkat.'));
      const delta = newDepth - f.depth;
      await db.transaction(async (tx) => {
        await tx.update(folders).set({ parentId, depth: newDepth, updatedAt: new Date() }).where(and(eq(folders.tenantId, ctx.tenantId), eq(folders.id, id)));
        for (const x of ids.slice(1)) {
          await tx.update(folders).set({ depth: scope.folders.get(x)!.depth + delta }).where(and(eq(folders.tenantId, ctx.tenantId), eq(folders.id, x)));
        }
        await audit(tx, ctx, 'folder.move', 'folder', id, {
          name: f.name, from: f.parentId ? scope.folders.get(f.parentId)?.name ?? null : null, to: parentId ? scope.folders.get(parentId)!.name : null,
        });
      }).catch(duplicateName);
    },

    /** Only empty folders: no subfolders and no documents, including documents in the trash (DMS-FR-005). */
    async remove(ctx: TenantContext, id: string) {
      const scope = await access.scope(ctx);
      scope.require(id, 'manage');
      if (!scope.folders.get(id)!.parentId) assertAdmin(ctx); // root folders are created, moved and deleted by owner/admin
      if ([...scope.folders.values()].some((f) => f.parentId === id)) throw new DomainError(msg('Folder masih berisi subfolder.'));
      const [docs] = await db.select({ n: count() }).from(documents).where(and(eq(documents.tenantId, ctx.tenantId), eq(documents.folderId, id)));
      if ((docs?.n ?? 0) > 0) throw new DomainError(msg('Folder masih berisi dokumen (termasuk di tempat sampah).'));
      const f = scope.folders.get(id)!;
      await db.transaction(async (tx) => {
        await tx.delete(folders).where(and(eq(folders.tenantId, ctx.tenantId), eq(folders.id, id)));
        await audit(tx, ctx, 'folder.delete', 'folder', id, { name: f.name });
      });
      return { parentId: f.parentId };
    },

    /** Adds a grant or changes its level (DMS-FR-012). */
    async setGrant(ctx: TenantContext, id: string, input: GrantInput) {
      const scope = await access.scope(ctx);
      scope.require(id, 'manage');
      const [kind, principalId] = input.principal.split(':') as ['department' | 'user', string];
      const [principal] = kind === 'department'
        ? await db.select({ name: departments.name }).from(departments).where(and(eq(departments.tenantId, ctx.tenantId), eq(departments.id, principalId))).limit(1)
        : await db.select({ name: users.name }).from(users).where(and(eq(users.tenantId, ctx.tenantId), eq(users.id, principalId), eq(users.isActive, true))).limit(1);
      if (!principal) throw new NotFoundError(kind === 'department' ? msg('departemen') : msg('pengguna'));
      const column = kind === 'department' ? folderGrants.departmentId : folderGrants.userId;
      const folderName = scope.folders.get(id)!.name;
      await db.transaction(async (tx) => {
        const [existing] = await tx.select({ id: folderGrants.id, level: folderGrants.level }).from(folderGrants)
          .where(and(eq(folderGrants.tenantId, ctx.tenantId), eq(folderGrants.folderId, id), eq(column, principalId))).for('update');
        if (existing?.level === input.level) return;
        if (existing) await tx.update(folderGrants).set({ level: input.level }).where(eq(folderGrants.id, existing.id));
        else await tx.insert(folderGrants).values({ tenantId: ctx.tenantId, folderId: id, [kind === 'department' ? 'departmentId' : 'userId']: principalId, level: input.level });
        await audit(tx, ctx, 'folder.access_change', 'folder', id, { name: folderName, principal: principal.name, level: input.level, from: existing?.level ?? null });
      });
    },

    async removeGrant(ctx: TenantContext, id: string, grantId: string) {
      const scope = await access.scope(ctx);
      scope.require(id, 'manage');
      await db.transaction(async (tx) => {
        const [row] = await tx.delete(folderGrants).where(and(eq(folderGrants.tenantId, ctx.tenantId), eq(folderGrants.folderId, id), eq(folderGrants.id, grantId)))
          .returning({ departmentId: folderGrants.departmentId, userId: folderGrants.userId, level: folderGrants.level });
        if (!row) throw new NotFoundError(msg('hak akses'));
        const [p] = row.departmentId
          ? await tx.select({ name: departments.name }).from(departments).where(and(eq(departments.tenantId, ctx.tenantId), eq(departments.id, row.departmentId)))
          : await tx.select({ name: users.name }).from(users).where(and(eq(users.tenantId, ctx.tenantId), eq(users.id, row.userId!)));
        await audit(tx, ctx, 'folder.access_change', 'folder', id, { name: scope.folders.get(id)!.name, principal: p?.name ?? null, level: null, from: row.level, change: 'revoke' });
      });
    },
  };
}
