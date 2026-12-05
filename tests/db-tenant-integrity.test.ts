import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  categories, departments, documentGrants, documentTags, documentTexts, documentVersions, documents, folderGrants, folders, tenants, users,
} from '@/db/schema';
import { closeTestDb, hasTestDb, resetDb, testDb } from './support/db';

const SHA = (c: string) => c.repeat(64);
const META = { title: 'x', description: null, confidentiality: 'internal' as const, effectiveDate: null, expiryDate: null, tags: [] };

/** Database-layer tenant isolation and document invariants (ADR-0002 §2, DMS-NFR-001, DMS-NFR-004). */
describe.skipIf(!hasTestDb)('database tenant integrity', () => {
  const db = () => testDb();
  async function tenantWithDocument(name: string) {
    const [t] = await db().insert(tenants).values({ name }).returning();
    const [d] = await db().insert(departments).values({ tenantId: t!.id, name: 'Gudang' }).returning();
    const [u] = await db().insert(users).values({ tenantId: t!.id, email: `${name}@example.test`, name, passwordHash: 'x', role: 'owner' }).returning();
    const [u2] = await db().insert(users).values({ tenantId: t!.id, email: `${name}-2@example.test`, name: `${name} 2`, passwordHash: 'x', role: 'staff', departmentId: d!.id }).returning();
    const [f] = await db().insert(folders).values({ tenantId: t!.id, name: 'SOP', departmentId: d!.id, createdBy: u!.id }).returning();
    const [c] = await db().insert(categories).values({ tenantId: t!.id, code: 'SOP', name: 'SOP' }).returning();
    const [doc] = await db().insert(documents).values({ tenantId: t!.id, number: 'SOP-2026-0001', title: 'Penerimaan barang', categoryId: c!.id, folderId: f!.id, ownerId: u2!.id, createdBy: u2!.id }).returning();
    const [v] = await db().insert(documentVersions).values({
      tenantId: t!.id, documentId: doc!.id, versionNo: 1, storageKey: `${t!.id}/${doc!.id}/v1`, fileName: 'sop.pdf', mimeType: 'application/pdf', sizeBytes: 1200, sha256: SHA('a'), uploadedBy: u2!.id, metadata: META,
    }).returning();
    return { tenant: t!, department: d!, owner: u!, staff: u2!, folder: f!, category: c!, document: doc!, version: v! };
  }

  beforeEach(async () => { await resetDb(); });
  afterAll(async () => { await closeTestDb(); });

  it('allows references inside the same tenant', async () => {
    const a = await tenantWithDocument('a');
    await expect(db().insert(folders).values({ tenantId: a.tenant.id, parentId: a.folder.id, depth: 2, name: 'Gudang Jakarta', createdBy: a.owner.id })).resolves.toBeDefined();
    await expect(db().insert(folderGrants).values({ tenantId: a.tenant.id, folderId: a.folder.id, departmentId: a.department.id, level: 'contribute' })).resolves.toBeDefined();
    await expect(db().insert(documentTexts).values({ tenantId: a.tenant.id, versionId: a.version.id, content: 'Perjanjian distribusi barang' })).resolves.toBeDefined();
    await expect(db().update(documents).set({ currentVersionId: a.version.id }).where(eq(documents.id, a.document.id))).resolves.toBeDefined();
  });

  it("rejects references to another tenant's department, user, folder, category, document and version", async () => {
    const a = await tenantWithDocument('a');
    const b = await tenantWithDocument('b');
    const t = a.tenant.id;
    await expect(db().insert(users).values({ tenantId: t, email: 'x@example.test', name: 'x', passwordHash: 'x', departmentId: b.department.id })).rejects.toThrow();
    await expect(db().insert(folders).values({ tenantId: t, parentId: b.folder.id, depth: 2, name: 'Bocor', createdBy: a.owner.id })).rejects.toThrow();
    await expect(db().insert(folders).values({ tenantId: t, name: 'Bocor', departmentId: b.department.id, createdBy: a.owner.id })).rejects.toThrow();
    await expect(db().insert(folderGrants).values({ tenantId: t, folderId: a.folder.id, userId: b.staff.id, level: 'view' })).rejects.toThrow();
    const doc = { tenantId: t, number: 'SOP-2026-0009', title: 'Bocor', ownerId: a.owner.id, createdBy: a.owner.id };
    await expect(db().insert(documents).values({ ...doc, categoryId: b.category.id, folderId: a.folder.id })).rejects.toThrow();
    await expect(db().insert(documents).values({ ...doc, categoryId: a.category.id, folderId: b.folder.id })).rejects.toThrow();
    await expect(db().update(documents).set({ currentVersionId: b.version.id }).where(eq(documents.id, a.document.id))).rejects.toThrow();
    await expect(db().insert(documentGrants).values({ tenantId: t, documentId: a.document.id, userId: b.staff.id })).rejects.toThrow();
    await expect(db().insert(documentTexts).values({ tenantId: t, versionId: b.version.id, content: 'x' })).rejects.toThrow();
    // A version's storage key must live under its own tenant's prefix (DMS-NFR-001).
    await expect(db().insert(documentVersions).values({
      tenantId: t, documentId: a.document.id, versionNo: 2, storageKey: `${b.tenant.id}/${a.document.id}/v2`, fileName: 'x.pdf', mimeType: 'application/pdf', sizeBytes: 1, sha256: SHA('b'), uploadedBy: a.owner.id, metadata: META,
    })).rejects.toThrow();
  });

  it('enforces document invariants', async () => {
    const a = await tenantWithDocument('a');
    const t = a.tenant.id;
    const version = (n: number, extra: Partial<typeof documentVersions.$inferInsert> = {}) => ({
      tenantId: t, documentId: a.document.id, versionNo: n, storageKey: `${t}/${a.document.id}/v${n}`, fileName: `v${n}.pdf`, mimeType: 'application/pdf', sizeBytes: 10, sha256: SHA(String(n)), uploadedBy: a.staff.id, metadata: META, ...extra,
    });
    // Folder names unique among siblings (case-insensitive), depth 1..5 and consistent with the parent.
    await expect(db().insert(folders).values({ tenantId: t, name: 'sop', createdBy: a.owner.id })).rejects.toThrow();
    await expect(db().insert(folders).values({ tenantId: t, name: 'Anak', depth: 1, parentId: a.folder.id, createdBy: a.owner.id })).rejects.toThrow();
    await expect(db().insert(folders).values({ tenantId: t, name: 'Dalam', depth: 6, parentId: a.folder.id, createdBy: a.owner.id })).rejects.toThrow();
    // A grant names exactly one principal, once per folder.
    await expect(db().insert(folderGrants).values({ tenantId: t, folderId: a.folder.id, level: 'view' })).rejects.toThrow();
    await expect(db().insert(folderGrants).values({ tenantId: t, folderId: a.folder.id, departmentId: a.department.id, userId: a.staff.id, level: 'view' })).rejects.toThrow();
    // Department and category names are unique per tenant regardless of case.
    await expect(db().insert(departments).values({ tenantId: t, name: 'gudang' })).rejects.toThrow();
    await expect(db().insert(categories).values({ tenantId: t, code: 'SOX', name: 'sop' })).rejects.toThrow();
    // Category codes are 2-6 upper-case characters; document numbers unique per tenant.
    await expect(db().insert(categories).values({ tenantId: t, code: 'sop1', name: 'x' })).rejects.toThrow();
    await expect(db().insert(documents).values({ tenantId: t, number: 'SOP-2026-0001', title: 'x', categoryId: a.category.id, folderId: a.folder.id, ownerId: a.owner.id, createdBy: a.owner.id })).rejects.toThrow();
    await expect(db().insert(documents).values({ tenantId: t, number: 'SOP-2026-0002', title: 'x', categoryId: a.category.id, folderId: a.folder.id, ownerId: a.owner.id, createdBy: a.owner.id, effectiveDate: '2026-12-01', expiryDate: '2026-11-30' })).rejects.toThrow();
    // One open version per document; a restore names an older version; nobody decides their own upload; decided <=> decidedAt.
    await expect(db().insert(documentVersions).values(version(2))).rejects.toThrow();
    await db().update(documentVersions).set({ status: 'approved', decidedBy: a.owner.id, decidedAt: new Date() }).where(eq(documentVersions.id, a.version.id));
    await expect(db().insert(documentVersions).values(version(2, { restoredFrom: 2 }))).rejects.toThrow();
    await expect(db().insert(documentVersions).values(version(2, { status: 'approved', decidedBy: a.staff.id, decidedAt: new Date() }))).rejects.toThrow();
    await expect(db().insert(documentVersions).values(version(2, { status: 'approved' }))).rejects.toThrow();
    await expect(db().insert(documentVersions).values(version(2, { sha256: 'not-a-hash' }))).rejects.toThrow();
    await expect(db().insert(documentVersions).values(version(2))).resolves.toBeDefined();
    // Tags are lower case.
    await expect(db().insert(documentTags).values({ tenantId: t, documentId: a.document.id, tag: 'Gudang' })).rejects.toThrow();
  });

  it('indexes extracted text in Indonesian and English', async () => {
    const a = await tenantWithDocument('a');
    await db().insert(documentTexts).values({ tenantId: a.tenant.id, versionId: a.version.id, content: 'Perjanjian kerja sama distribusi. The supplier agreements are renewed yearly.' });
    const [row] = await db().select({ v: documentTexts.searchVector }).from(documentTexts).where(eq(documentTexts.versionId, a.version.id));
    expect(row!.v).toContain("'janji'"); // Indonesian stem of "perjanjian"
    expect(row!.v).toContain("'agreement'"); // English stem
  });
});
