import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { auditEvents, categories, departments, documentGrants, documentVersions, documents, folderGrants, folders, users } from '@/db/schema';
import { documentLevel, folderLevels, versionVisible, visibleParent, type Confidentiality, type FolderGrant, type FolderNode, type Level, type Principal } from '@/modules/access/policy';
import { accessRepo, visibleDocumentsSql } from '@/modules/access/repository';
import { foldersRepo } from '@/modules/folders/repository';
import { DomainError, ForbiddenError, NotFoundError, type TenantContext } from '@/modules/shared/policy';
import { closeTestDb, hasTestDb, resetDb, testDb } from './support/db';
import { seedTenant } from './support/fixtures';

// Tree: root A (dept GDG) > A1 > A11 ; root B > B1 ; root C (no grants)
const F: FolderNode[] = [
  { id: 'A', parentId: null, departmentId: 'GDG' }, { id: 'A1', parentId: 'A', departmentId: null }, { id: 'A11', parentId: 'A1', departmentId: null },
  { id: 'B', parentId: null, departmentId: null }, { id: 'B1', parentId: 'B', departmentId: null }, { id: 'C', parentId: null, departmentId: null },
];
const who = (role: Principal['role'], departmentId: string | null = null, userId = 'u'): Principal => ({ userId, role, departmentId });
const levels = (p: Principal, g: FolderGrant[] = []) => Object.fromEntries(folderLevels(p, F, g));

describe('access policy (DMS-FR-012, DMS-D-010)', () => {
  it('owner and admin manage every folder', () => {
    for (const role of ['owner', 'admin'] as const) expect(Object.values(levels(who(role))).every((l) => l === 'manage') && Object.keys(levels(who(role))).length === 6).toBe(true);
  });
  it('owning department: members contribute, the manager manages, inherited by subfolders', () => {
    expect(levels(who('staff', 'GDG'))).toEqual({ A: 'contribute', A1: 'contribute', A11: 'contribute' });
    expect(levels(who('manager', 'GDG'))).toEqual({ A: 'manage', A1: 'manage', A11: 'manage' });
    expect(levels(who('manager', 'KEU'))).toEqual({});
  });
  it('grants inherit down, only raise, and are capped by role', () => {
    const g: FolderGrant[] = [
      { folderId: 'B', departmentId: 'KEU', userId: null, level: 'view' },
      { folderId: 'B1', departmentId: null, userId: 'u', level: 'manage' },
      { folderId: 'A1', departmentId: 'KEU', userId: null, level: 'view' },
      { folderId: 'C', departmentId: null, userId: 'other', level: 'manage' },
    ];
    expect(levels(who('manager', 'KEU'), g)).toEqual({ B: 'view', B1: 'manage', A1: 'view', A11: 'view' });
    expect(levels(who('staff', 'KEU'), g)).toEqual({ B: 'view', B1: 'contribute', A1: 'view', A11: 'view' }); // staff capped at contribute
    expect(levels(who('staff', null), g)).toEqual({ B1: 'contribute' }); // only the direct user grant
    // A view grant below a department-owned folder does not lower inherited contribute.
    expect(levels(who('staff', 'GDG'), [{ folderId: 'A1', departmentId: 'GDG', userId: null, level: 'view' }]).A11).toBe('contribute');
  });
  it('documents: Internal follows the folder, Terbatas needs Kontribusi, Rahasia only owner/admin, document owner and appointees', () => {
    const doc = (confidentiality: Confidentiality, ownerId = 'x', currentVersionId: string | null = 'v1') => ({ confidentiality, ownerId, currentVersionId });
    const p = who('staff', 'GDG');
    const cases: [Level | null, Confidentiality, boolean, Level | null][] = [
      ['view', 'internal', false, 'view'], [null, 'internal', false, null],
      ['view', 'restricted', false, null], ['contribute', 'restricted', false, 'contribute'],
      ['manage', 'confidential', false, null], [null, 'confidential', true, 'view'],
      // An appointment only lets someone read: never above what the confidentiality allows (DMS-D-018).
      ['contribute', 'confidential', true, 'view'], ['view', 'restricted', true, 'view'], ['contribute', 'internal', true, 'contribute'],
    ];
    for (const [folder, c, appointed, expected] of cases) expect(documentLevel(p, folder, doc(c), appointed), `${folder}/${c}/${appointed}`).toBe(expected);
    expect(documentLevel(p, null, doc('confidential', 'u'), false)).toBe('view'); // own document
    // Draft-only documents: Kontribusi+ and the owner; readers and appointees wait for the first effective version.
    expect(documentLevel(p, 'view', doc('internal', 'x', null), false)).toBeNull();
    expect(documentLevel(p, 'view', doc('confidential', 'x', null), true)).toBeNull();
    expect(documentLevel(p, 'contribute', doc('internal', 'x', null), false)).toBe('contribute');
    expect(documentLevel(p, null, doc('internal', 'u', null), false)).toBe('view');
    expect(versionVisible('view', { status: 'draft', uploadedBy: 'x' }, 'u')).toBe(false);
    expect(versionVisible('view', { status: 'draft', uploadedBy: 'u' }, 'u')).toBe(true);
    expect(versionVisible('view', { status: 'superseded', uploadedBy: 'x' }, 'u')).toBe(true);
    expect(versionVisible('contribute', { status: 'rejected', uploadedBy: 'x' }, 'u')).toBe(true);
    expect(documentLevel(who('admin'), null, doc('confidential'), false)).toBe('manage');
  });
  it('a folder under a hidden parent is shown as a root', () => {
    const byId = new Map(F.map((f) => [f.id, f]));
    const lv = new Map<string, Level>([['A11', 'view'], ['B', 'view'], ['B1', 'view']]);
    expect(visibleParent(byId.get('A11')!, byId, lv)).toBeNull();
    expect(visibleParent(byId.get('B1')!, byId, lv)).toBe('B');
  });
});

describe.skipIf(!hasTestDb)('folders and access in the database', () => {
  beforeEach(async () => { await resetDb(); });
  afterAll(async () => { await closeTestDb(); });
  const repo = () => foldersRepo(testDb());

  async function setup() {
    const a = await seedTenant('A', ['owner', 'admin', 'manager', 'staff', 'staff', 'manager']);
    const [owner, admin, mgrGdg, staffGdg, staffKeu, mgrKeu] = a.all as [TenantContext, TenantContext, TenantContext, TenantContext, TenantContext, TenantContext];
    const [gdg, keu] = await testDb().insert(departments).values([{ tenantId: a.tenant.id, name: 'Gudang' }, { tenantId: a.tenant.id, name: 'Keuangan' }]).returning();
    const dept = async (c: TenantContext, d: string) => testDb().update(users).set({ departmentId: d }).where(eq(users.id, c.userId));
    await dept(mgrGdg, gdg!.id); await dept(staffGdg, gdg!.id); await dept(staffKeu, keu!.id); await dept(mgrKeu, keu!.id);
    return { a, owner, admin, mgrGdg, staffGdg, staffKeu, mgrKeu, gdg: gdg!, keu: keu! };
  }

  it('creates a tree within the rules: roots by admin, subfolders by managers, depth ≤ 5, unique sibling names', async () => {
    const s = await setup();
    await expect(repo().create(s.mgrGdg, null, { name: 'Gudang', departmentId: s.gdg.id })).rejects.toBeInstanceOf(ForbiddenError);
    const root = await repo().create(s.admin, null, { name: 'Gudang', departmentId: s.gdg.id });
    const sop = await repo().create(s.mgrGdg, root.id, { name: 'SOP' });
    await expect(repo().create(s.mgrGdg, root.id, { name: 'sop' })).rejects.toBeInstanceOf(DomainError);
    await expect(repo().create(s.staffGdg, root.id, { name: 'Draf' })).rejects.toBeInstanceOf(ForbiddenError); // contribute only
    await expect(repo().create(s.mgrKeu, root.id, { name: 'X' })).rejects.toBeInstanceOf(NotFoundError); // invisible
    await expect(repo().create(s.mgrGdg, sop.id, { name: 'X', departmentId: s.keu.id })).rejects.toBeInstanceOf(ForbiddenError); // not their department
    let parent = sop.id;
    for (const n of ['L3', 'L4', 'L5']) parent = (await repo().create(s.mgrGdg, parent, { name: n })).id;
    await expect(repo().create(s.mgrGdg, parent, { name: 'L6' })).rejects.toBeInstanceOf(DomainError);
    const tree = await repo().tree(s.staffGdg);
    expect(tree.map((t) => [t.name, t.level])).toEqual(expect.arrayContaining([['Gudang', 'contribute'], ['SOP', 'contribute'], ['L5', 'contribute']]));
    expect(await repo().tree(s.staffKeu)).toEqual([]);
  });

  it('grants: department and user, inherited, managed only with Kelola, audited, other tenants rejected', async () => {
    const s = await setup(); const b = await seedTenant('B');
    const root = await repo().create(s.admin, null, { name: 'Keuangan' });
    const sub = await repo().create(s.admin, root.id, { name: 'Pajak' });
    await repo().setGrant(s.admin, root.id, { principal: `department:${s.keu.id}`, level: 'view' });
    await repo().setGrant(s.admin, sub.id, { principal: `user:${s.staffGdg.userId}`, level: 'contribute' });
    expect((await repo().tree(s.staffKeu)).map((t) => [t.name, t.level])).toEqual([['Keuangan', 'view'], ['Pajak', 'view']]);
    const gdgTree = await repo().tree(s.staffGdg);
    expect(gdgTree).toEqual([expect.objectContaining({ name: 'Pajak', parentId: null, level: 'contribute' })]); // hidden parent: shown as root
    await expect(repo().get(s.staffGdg, root.id)).rejects.toBeInstanceOf(NotFoundError);
    expect((await repo().get(s.staffGdg, sub.id)).crumbs).toEqual([]);

    await expect(repo().setGrant(s.mgrKeu, root.id, { principal: `user:${s.staffGdg.userId}`, level: 'view' })).rejects.toBeInstanceOf(ForbiddenError); // view only
    await repo().setGrant(s.admin, root.id, { principal: `department:${s.keu.id}`, level: 'manage' });
    expect((await accessRepo(testDb()).scope(s.mgrKeu)).level(sub.id)).toBe('manage');
    expect((await accessRepo(testDb()).scope(s.staffKeu)).level(sub.id)).toBe('contribute'); // role cap
    await expect(repo().setGrant(s.mgrKeu, sub.id, { principal: `user:${b.owner.userId}`, level: 'view' })).rejects.toBeInstanceOf(NotFoundError);
    const g = await repo().grants(s.mgrKeu, sub.id);
    expect(g.direct.map((x) => [x.kind, x.level])).toEqual([['user', 'contribute']]);
    expect(g.inherited.map((x) => [x.name, x.folderName, x.level])).toEqual([['Keuangan', 'Keuangan', 'manage']]);
    await repo().removeGrant(s.mgrKeu, sub.id, g.direct[0]!.id);
    expect(await repo().tree(s.staffGdg)).toEqual([]);
    const logs = await testDb().select().from(auditEvents).where(eq(auditEvents.action, 'folder.access_change'));
    expect(logs.map((l) => l.details)).toContainEqual(expect.objectContaining({ principal: 'Keuangan', level: 'manage', from: 'view' }));
    expect(logs.map((l) => l.details)).toContainEqual(expect.objectContaining({ change: 'revoke', from: 'contribute' }));
    await expect(repo().grants(s.staffKeu, root.id)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await repo().tree(b.owner))).toEqual([]); // tenant B sees nothing of tenant A
  });

  it('rename, department change (admin only), move with subtree depths, no cycles, delete only when empty', async () => {
    const s = await setup();
    const root = await repo().create(s.admin, null, { name: 'Gudang', departmentId: s.gdg.id });
    const other = await repo().create(s.admin, null, { name: 'Arsip' });
    const sop = await repo().create(s.mgrGdg, root.id, { name: 'SOP' });
    const deep = await repo().create(s.mgrGdg, sop.id, { name: 'Lama' });
    await repo().update(s.mgrGdg, sop.id, { name: 'SOP Gudang', departmentId: undefined });
    await expect(repo().update(s.mgrGdg, sop.id, { name: 'SOP Gudang', departmentId: s.keu.id })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(repo().move(s.mgrGdg, root.id, deep.id)).rejects.toBeInstanceOf(DomainError); // into its own subtree
    await expect(repo().move(s.mgrGdg, sop.id, other.id)).rejects.toBeInstanceOf(NotFoundError); // destination invisible
    await expect(repo().move(s.mgrGdg, sop.id, null)).rejects.toBeInstanceOf(ForbiddenError); // root needs admin
    await repo().move(s.admin, sop.id, other.id);
    const depth = async (id: string) => (await testDb().select({ d: folders.depth }).from(folders).where(eq(folders.id, id)))[0]!.d;
    expect([await depth(sop.id), await depth(deep.id)]).toEqual([2, 3]);
    await repo().move(s.admin, sop.id, null);
    expect([await depth(sop.id), await depth(deep.id)]).toEqual([1, 2]);
    await expect(repo().remove(s.admin, sop.id)).rejects.toBeInstanceOf(DomainError); // has a subfolder
    const [cat] = await testDb().insert(categories).values({ tenantId: s.a.tenant.id, code: 'SOP', name: 'SOP' }).returning();
    await testDb().insert(documents).values({ tenantId: s.a.tenant.id, number: 'SOP-2026-0001', title: 'x', categoryId: cat!.id, folderId: deep.id, ownerId: s.admin.userId, createdBy: s.admin.userId, deletedAt: new Date(), deletedBy: s.admin.userId });
    await expect(repo().remove(s.admin, deep.id)).rejects.toBeInstanceOf(DomainError); // a trashed document still counts
    await expect(repo().remove(s.mgrGdg, root.id)).rejects.toBeInstanceOf(ForbiddenError); // root: owner/admin only
    expect(await repo().remove(s.admin, other.id)).toEqual({ parentId: null });
    const actions = (await testDb().select({ a: auditEvents.action }).from(auditEvents).where(eq(auditEvents.entityType, 'folder'))).map((r) => r.a);
    expect(actions).toEqual(expect.arrayContaining(['folder.create', 'folder.rename', 'folder.move', 'folder.delete']));
  });

  it('visibleDocumentsSql matches documentLevel for every role, confidentiality and appointment', async () => {
    const s = await setup();
    const gudang = await repo().create(s.admin, null, { name: 'Gudang', departmentId: s.gdg.id });
    const keuangan = await repo().create(s.admin, null, { name: 'Keuangan', departmentId: s.keu.id });
    await repo().setGrant(s.admin, keuangan.id, { principal: `department:${s.gdg.id}`, level: 'view' });
    const [cat] = await testDb().insert(categories).values({ tenantId: s.a.tenant.id, code: 'SOP', name: 'SOP' }).returning();
    let n = 0;
    const docs: { id: string; folderId: string; confidentiality: Confidentiality; ownerId: string; currentVersionId: string | null }[] = [];
    for (const folderId of [gudang.id, keuangan.id]) for (const confidentiality of ['internal', 'restricted', 'confidential'] as const) for (const ownerId of [s.admin.userId, s.staffGdg.userId]) for (const effective of [true, false]) {
      const [d] = await testDb().insert(documents).values({ tenantId: s.a.tenant.id, number: `SOP-2026-${String(++n).padStart(4, '0')}`, title: 'x', categoryId: cat!.id, folderId, ownerId, confidentiality, createdBy: ownerId }).returning();
      let currentVersionId: string | null = null;
      if (effective) {
        const [v] = await testDb().insert(documentVersions).values({ tenantId: s.a.tenant.id, documentId: d!.id, versionNo: 1, storageKey: `${s.a.tenant.id}/${d!.id}/v1`, fileName: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 1, sha256: 'a'.repeat(64), uploadedBy: ownerId, metadata: { title: 'x', description: null, confidentiality: 'internal', effectiveDate: null, expiryDate: null, tags: [] }, status: 'approved', decidedBy: ownerId === s.admin.userId ? s.owner.userId : s.admin.userId, decidedAt: new Date() }).returning();
        await testDb().update(documents).set({ currentVersionId: v!.id }).where(eq(documents.id, d!.id));
        currentVersionId = v!.id;
      }
      docs.push({ id: d!.id, folderId, confidentiality, ownerId, currentVersionId });
    }
    const appointed = docs.filter((d) => d.folderId === keuangan.id && d.confidentiality === 'confidential' && d.ownerId === s.admin.userId);
    expect(appointed).toHaveLength(2); // one effective, one draft-only
    await testDb().insert(documentGrants).values(appointed.map((d) => ({ tenantId: s.a.tenant.id, documentId: d.id, userId: s.mgrGdg.userId })));
    for (const ctx of [s.owner, s.mgrGdg, s.staffGdg, s.staffKeu, s.mgrKeu]) {
      const scope = await accessRepo(testDb()).scope(ctx);
      const rows = await testDb().select({ id: documents.id }).from(documents).where(and(eq(documents.tenantId, s.a.tenant.id), visibleDocumentsSql(scope)));
      const expected = docs.filter((d) => documentLevel(scope.principal, scope.level(d.folderId), d, ctx.userId === s.mgrGdg.userId && appointed.some((x) => x.id === d.id)) !== null).map((d) => d.id).sort();
      expect(rows.map((r) => r.id).sort(), ctx.role).toEqual(expected);
    }
    // Spot checks: Gudang staff see Keuangan internal (view grant) but not its restricted documents.
    const staffScope = await accessRepo(testDb()).scope(s.staffGdg);
    expect(staffScope.level(keuangan.id)).toBe('view');
    await testDb().update(users).set({ isActive: false }).where(eq(users.id, s.staffGdg.userId));
    expect((await accessRepo(testDb()).scope(s.staffGdg)).levels.size).toBe(0); // deactivated: nothing
    expect(await testDb().select().from(folderGrants)).toHaveLength(1);
  });
});
