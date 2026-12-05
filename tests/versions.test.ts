import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { auditEvents, categories, departments, documentTexts, documentVersions, documents, users } from '@/db/schema';
import { metadataChanges, textDiff } from '@/modules/documents/compare';
import { documentsRepo } from '@/modules/documents/repository';
import { metadataInput, newDocumentInput } from '@/modules/documents/schema';
import { readObject, writeLocalObject } from '@/modules/files/storage';
import { foldersRepo } from '@/modules/folders/repository';
import { DomainError, ForbiddenError, NotFoundError, type TenantContext } from '@/modules/shared/policy';
import { samplePdf } from '../scripts/sample-files';
import { closeTestDb, hasTestDb, resetDb, testDb } from './support/db';
import { seedTenant } from './support/fixtures';

describe('textDiff and metadataChanges (DMS-FR-010)', () => {
  it('marks added and removed lines and collapses long unchanged runs around them', () => {
    const before = Array.from({ length: 20 }, (_, i) => `baris ${i + 1}`).join('\n');
    const after = before.replace('baris 10', 'baris sepuluh').concat('\nbaris 21');
    const d = textDiff(before, after)!;
    expect([d.added, d.removed, d.identical]).toEqual([2, 1, false]);
    expect(d.rows[0]).toEqual({ kind: 'skip', count: 6 }); // lines 1-6, then 3 lines of context before line 10
    expect(d.rows.filter((r) => r.kind === 'del')).toEqual([{ kind: 'del', a: 10, b: null, text: 'baris 10' }]);
    expect(d.rows.filter((r) => r.kind === 'add').map((r) => r.kind !== 'skip' && [r.b, r.text])).toEqual([[10, 'baris sepuluh'], [21, 'baris 21']]);
    expect(d.rows.filter((r) => r.kind === 'skip')).toEqual([{ kind: 'skip', count: 6 }, { kind: 'skip', count: 4 }]); // lines 1-6 and 14-17
    expect(textDiff('a\nb', 'a\nb')!.identical).toBe(true);
  });

  it('lists only the metadata fields that differ; tag order does not matter', () => {
    const base = { title: 'SOP', description: null, confidentiality: 'internal' as const, effectiveDate: null, expiryDate: null, tags: ['a', 'b'] };
    expect(metadataChanges(base, { ...base, tags: ['b', 'a'] })).toEqual([]);
    expect(metadataChanges(base, { ...base, title: 'SOP v2', expiryDate: '2027-01-31' }).map((c) => [c.field, c.before, c.after]))
      .toEqual([['title', 'SOP', 'SOP v2'], ['expiryDate', null, '2027-01-31']]);
  });
});

const dir = mkdtempSync(path.join(tmpdir(), 'dms-versions-'));
beforeAll(() => { process.env.LOCAL_STORAGE_DIR = dir; });
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

describe.skipIf(!hasTestDb)('versions: new version, restore, discard, metadata, compare (DMS-FR-007/009/010)', () => {
  beforeEach(async () => { await resetDb(); });
  afterAll(async () => { await closeTestDb(); });
  const repo = () => documentsRepo(testDb());

  async function setup() {
    const a = await seedTenant('A', ['owner', 'manager', 'staff', 'staff', 'staff']);
    const [owner, mgr, staff, colleague, reader] = a.all as [TenantContext, TenantContext, TenantContext, TenantContext, TenantContext];
    const [gdg] = await testDb().insert(departments).values({ tenantId: a.tenant.id, name: 'Gudang' }).returning();
    for (const c of [mgr, staff, colleague]) await testDb().update(users).set({ departmentId: gdg!.id }).where(eq(users.id, c.userId));
    const folder = await foldersRepo(testDb()).create(owner, null, { name: 'Gudang', departmentId: gdg!.id });
    await foldersRepo(testDb()).setGrant(owner, folder.id, { principal: `user:${reader.userId}`, level: 'view' });
    const [cat] = await testDb().insert(categories).values({ tenantId: a.tenant.id, code: 'SOP', name: 'SOP' }).returning();
    const bytes = samplePdf('SOP Penerimaan', ['Barang diperiksa di dok.', 'Petugas mencatat jumlah.']);
    const { key } = await repo().prepareUpload(staff, { folderId: folder.id, fileName: 'sop.pdf', size: bytes.length });
    await writeLocalObject(key, bytes);
    const doc = await repo().createFromUpload(staff, newDocumentInput.parse({ key, fileName: 'sop.pdf', folderId: folder.id, categoryId: cat!.id, title: 'SOP Penerimaan', confidentiality: 'internal', tags: 'gudang' }));
    return { a, owner, mgr, staff, colleague, reader, folder, doc, v1Bytes: bytes };
  }
  const versionsOf = (documentId: string) => testDb().select().from(documentVersions).where(eq(documentVersions.documentId, documentId)).orderBy(documentVersions.versionNo);
  /** D5 builds the review; here a version is approved directly (and the previous one superseded). */
  async function approve(documentId: string, versionNo: number, by: TenantContext) {
    const all = await versionsOf(documentId);
    for (const v of all) if (v.status === 'approved') await testDb().update(documentVersions).set({ status: 'superseded' }).where(eq(documentVersions.id, v.id));
    const v = all.find((x) => x.versionNo === versionNo)!;
    await testDb().update(documentVersions).set({ status: 'approved', decidedBy: by.userId, decidedAt: new Date() }).where(eq(documentVersions.id, v.id));
    await testDb().update(documents).set({ currentVersionId: v.id }).where(eq(documents.id, documentId));
    return v;
  }
  async function newVersion(ctx: TenantContext, documentId: string, bytes: Uint8Array, changeNote = 'Revisi prosedur', fileName = 'sop-v2.pdf') {
    const { key } = await repo().prepareVersionUpload(ctx, documentId, { fileName, size: bytes.length });
    await writeLocalObject(key, bytes);
    return { key, ...(await repo().createVersion(ctx, documentId, { key, fileName, changeNote })) };
  }

  it('adds a new draft version with its note, text and metadata; refuses readers, a second open version and identical files', async () => {
    const s = await setup();
    await expect(repo().prepareVersionUpload(s.staff, s.doc.id, { fileName: 'b.pdf', size: 10 })).rejects.toBeInstanceOf(DomainError); // v1 is still a draft
    await approve(s.doc.id, 1, s.mgr);
    await expect(repo().prepareVersionUpload(s.reader, s.doc.id, { fileName: 'b.pdf', size: 10 })).rejects.toBeInstanceOf(ForbiddenError);
    // The same file as version 1: refused and the upload removed.
    const { key: dupKey } = await repo().prepareVersionUpload(s.colleague, s.doc.id, { fileName: 'sama.pdf', size: s.v1Bytes.length });
    await writeLocalObject(dupKey, s.v1Bytes);
    await expect(repo().createVersion(s.colleague, s.doc.id, { key: dupKey, fileName: 'sama.pdf', changeNote: 'Sama' })).rejects.toBeInstanceOf(DomainError);
    expect(await readObject(dupKey, 1e6)).toBeNull();

    const v2 = await newVersion(s.colleague, s.doc.id, samplePdf('SOP Penerimaan', ['Barang diperiksa di dok.', 'Petugas mencatat jumlah dan suhu.']));
    expect(v2.versionNo).toBe(2);
    const rows = await versionsOf(s.doc.id);
    expect(rows.map((v) => [v.versionNo, v.status, v.changeNote])).toEqual([[1, 'approved', null], [2, 'draft', 'Revisi prosedur']]);
    expect(rows[1]!.metadata).toEqual({ title: 'SOP Penerimaan', description: null, confidentiality: 'internal', effectiveDate: null, expiryDate: null, tags: ['gudang'] });
    const [text] = await testDb().select().from(documentTexts).where(eq(documentTexts.versionId, v2.id));
    expect(text!.content).toContain('suhu');
    // Readers keep seeing version 1 (in force); contributors see the draft.
    const forReader = await repo().get(s.reader, s.doc.id);
    expect([forReader.status, forReader.versions.map((v) => v.versionNo), forReader.can.newVersion]).toEqual(['effective', [1], false]);
    const forStaff = await repo().get(s.staff, s.doc.id);
    expect([forStaff.versions.map((v) => v.versionNo), forStaff.openVersionNo, forStaff.can.newVersion]).toEqual([[2, 1], 2, false]);
    await expect(repo().prepareVersionUpload(s.staff, s.doc.id, { fileName: 'c.pdf', size: 10 })).rejects.toBeInstanceOf(DomainError);
    const [log] = await testDb().select().from(auditEvents).where(eq(auditEvents.action, 'document.version_upload'));
    expect(log!.details).toMatchObject({ version: 2, fileName: 'sop-v2.pdf', reason: 'Revisi prosedur' });
  });

  it('restores an older version as a new draft with the same file, counted once in the quota; a discarded restore keeps the file', async () => {
    const s = await setup();
    await approve(s.doc.id, 1, s.mgr);
    await newVersion(s.staff, s.doc.id, samplePdf('SOP Penerimaan', ['Isi baru.']));
    const v1 = (await versionsOf(s.doc.id))[0]!;
    await expect(repo().restoreVersion(s.staff, v1.id, 'Kembali ke v1')).rejects.toBeInstanceOf(DomainError); // v2 still open
    await approve(s.doc.id, 2, s.mgr);
    const before = (await repo().limits(s.staff)).usedBytes;
    await expect(repo().restoreVersion(s.reader, v1.id, 'Kembali ke v1')).rejects.toBeInstanceOf(ForbiddenError);
    const v2 = (await versionsOf(s.doc.id))[1]!;
    await expect(repo().restoreVersion(s.staff, v2.id, 'Sedang berlaku')).rejects.toBeInstanceOf(DomainError);

    const restored = await repo().restoreVersion(s.colleague, v1.id, 'Kembali ke prosedur lama');
    expect(restored.versionNo).toBe(3);
    const v3 = (await versionsOf(s.doc.id))[2]!;
    expect(v3).toMatchObject({ status: 'draft', restoredFrom: 1, storageKey: v1.storageKey, sha256: v1.sha256, uploadedBy: s.colleague.userId, changeNote: 'Kembali ke prosedur lama' });
    expect((await testDb().select().from(documentTexts).where(eq(documentTexts.versionId, v3.id)))[0]!.content).toContain('Barang diperiksa');
    expect((await repo().limits(s.staff)).usedBytes).toBe(before);
    const [log] = await testDb().select().from(auditEvents).where(eq(auditEvents.action, 'document.version_restore'));
    expect(log!.details).toMatchObject({ version: 3, from: 1 });

    // Discard: not by another staff member, yes by its uploader; the shared file stays because version 1 uses it.
    await expect(repo().discardDraft(s.staff, v3.id)).rejects.toBeInstanceOf(ForbiddenError);
    await repo().discardDraft(s.colleague, v3.id);
    expect((await versionsOf(s.doc.id)).map((v) => v.versionNo)).toEqual([1, 2]);
    expect(await readObject(v1.storageKey, 1e6)).not.toBeNull();
    expect((await testDb().select({ n: documents.latestVersionNo }).from(documents).where(eq(documents.id, s.doc.id)))[0]!.n).toBe(2);
    // Version 1 of a new document cannot be discarded on its own.
    await expect(repo().discardDraft(s.staff, (await testDb().select().from(documentVersions).where(and(eq(documentVersions.documentId, s.doc.id), eq(documentVersions.versionNo, 1))))[0]!.id))
      .rejects.toBeInstanceOf(DomainError);
  });

  it('discarding an uploaded draft deletes its file; a manager (Kelola) may discard drafts of others', async () => {
    const s = await setup();
    await approve(s.doc.id, 1, s.mgr);
    const v2 = await newVersion(s.staff, s.doc.id, samplePdf('Baru', ['x']));
    await repo().discardDraft(s.mgr, v2.id);
    expect(await readObject(v2.key, 1e6)).toBeNull();
    const [log] = await testDb().select().from(auditEvents).where(eq(auditEvents.action, 'document.draft_delete'));
    expect(log!.details).toMatchObject({ version: 2 });
    expect((await newVersion(s.staff, s.doc.id, samplePdf('Lagi', ['y']))).versionNo).toBe(2); // numbers stay continuous
  });

  it('edits metadata with audit; confidentiality only by the owner or Kelola; an open draft follows, decided versions keep theirs', async () => {
    const s = await setup();
    await approve(s.doc.id, 1, s.mgr);
    await newVersion(s.staff, s.doc.id, samplePdf('SOP Penerimaan', ['Isi baru.']));
    const input = (over: Record<string, string>) => metadataInput.parse({ title: 'SOP Penerimaan', confidentiality: 'internal', tags: 'gudang', ...over });
    await expect(repo().updateMetadata(s.colleague, s.doc.id, input({ confidentiality: 'restricted' }))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(repo().updateMetadata(s.reader, s.doc.id, input({ title: 'Lain' }))).rejects.toBeInstanceOf(ForbiddenError);
    expect(await repo().updateMetadata(s.colleague, s.doc.id, input({}))).toEqual({ changed: false });
    await repo().updateMetadata(s.colleague, s.doc.id, input({ title: 'SOP Penerimaan Barang', tags: 'gudang, suhu', expiryDate: '2027-06-30' }));
    await repo().updateMetadata(s.staff, s.doc.id, input({ title: 'SOP Penerimaan Barang', tags: 'gudang, suhu', expiryDate: '2027-06-30', confidentiality: 'restricted' })); // owner
    const [v1, v2] = await versionsOf(s.doc.id);
    expect(v1!.metadata).toMatchObject({ title: 'SOP Penerimaan', confidentiality: 'internal', tags: ['gudang'] });
    expect(v2!.metadata).toMatchObject({ title: 'SOP Penerimaan Barang', confidentiality: 'restricted', tags: ['gudang', 'suhu'], expiryDate: '2027-06-30' });
    const doc = await repo().get(s.staff, s.doc.id);
    expect([doc.title, doc.tags, doc.confidentiality]).toEqual(['SOP Penerimaan Barang', ['gudang', 'suhu'], 'restricted']);
    const logs = await testDb().select().from(auditEvents).where(eq(auditEvents.action, 'document.update')).orderBy(auditEvents.createdAt);
    expect(logs.map((l) => (l.details as { fields: string[] }).fields)).toEqual([['title', 'expiryDate', 'tags'], ['confidentiality']]);
  });

  it('compares two visible versions: metadata, text diff and audit; drafts are not comparable for readers', async () => {
    const s = await setup();
    await approve(s.doc.id, 1, s.mgr);
    await repo().updateMetadata(s.staff, s.doc.id, metadataInput.parse({ title: 'SOP Penerimaan Barang', confidentiality: 'internal', tags: 'gudang' }));
    const v2 = await newVersion(s.staff, s.doc.id, samplePdf('SOP Penerimaan', ['Barang diperiksa di dok.', 'Petugas mencatat jumlah dan suhu.']));
    const v1 = (await versionsOf(s.doc.id))[0]!;
    const cmp = await repo().compare(s.mgr, s.doc.id, v2.id, v1.id); // order does not matter: older first
    expect([cmp.a.versionNo, cmp.b.versionNo, cmp.sameFile]).toEqual([1, 2, false]);
    expect(cmp.metadata.map((m) => [m.field, m.before, m.after])).toEqual([['title', 'SOP Penerimaan', 'SOP Penerimaan Barang']]);
    expect(cmp.text.kind).toBe('diff');
    if (cmp.text.kind === 'diff') {
      expect(cmp.text.rows.filter((r) => r.kind === 'add').map((r) => r.kind !== 'skip' && r.text).join(' ')).toContain('suhu');
      expect(cmp.text.removed).toBeGreaterThan(0);
    }
    await expect(repo().compare(s.reader, s.doc.id, v1.id, v2.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(repo().compare(s.mgr, s.doc.id, v1.id, v1.id)).rejects.toBeInstanceOf(NotFoundError);
    const b = await seedTenant('B');
    await expect(repo().compare(b.owner, s.doc.id, v1.id, v2.id)).rejects.toBeInstanceOf(NotFoundError);
    const [log] = await testDb().select().from(auditEvents).where(eq(auditEvents.action, 'document.compare'));
    expect(log!.details).toMatchObject({ from: 1, version: 2 });
  });
});
