import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { auditEvents, categories, departments, documentTexts, documentVersions, documents, tenants, users } from '@/db/schema';
import { documentsRepo } from '@/modules/documents/repository';
import { newDocumentInput } from '@/modules/documents/schema';
import { readObject, writeLocalObject } from '@/modules/files/storage';
import { foldersRepo } from '@/modules/folders/repository';
import { DomainError, ForbiddenError, NotFoundError, type TenantContext } from '@/modules/shared/policy';
import { sampleDocx, samplePdf } from '../scripts/sample-files';
import { closeTestDb, hasTestDb, resetDb, testDb } from './support/db';
import { seedTenant } from './support/fixtures';

const dir = mkdtempSync(path.join(tmpdir(), 'dms-storage-'));
beforeAll(() => { process.env.LOCAL_STORAGE_DIR = dir; });
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

describe.skipIf(!hasTestDb)('documents: upload, numbering, visibility (DMS-FR-007/008/013)', () => {
  beforeEach(async () => { await resetDb(); });
  afterAll(async () => { await closeTestDb(); });
  const repo = () => documentsRepo(testDb());
  const year = Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Jakarta' }).format(new Date()));

  async function setup() {
    const a = await seedTenant('A', ['owner', 'manager', 'staff', 'staff']);
    const [owner, mgr, staff, reader] = a.all as [TenantContext, TenantContext, TenantContext, TenantContext];
    const [gdg] = await testDb().insert(departments).values({ tenantId: a.tenant.id, name: 'Gudang' }).returning();
    for (const c of [mgr, staff]) await testDb().update(users).set({ departmentId: gdg!.id }).where(eq(users.id, c.userId));
    const folder = await foldersRepo(testDb()).create(owner, null, { name: 'Gudang', departmentId: gdg!.id });
    await foldersRepo(testDb()).setGrant(owner, folder.id, { principal: `user:${reader.userId}`, level: 'view' });
    const [cat] = await testDb().insert(categories).values({ tenantId: a.tenant.id, code: 'SOP', name: 'SOP' }).returning();
    return { a, owner, mgr, staff, reader, folder, gdg: gdg!, cat: cat! };
  }
  async function upload(ctx: TenantContext, folderId: string, categoryId: string, fileName: string, bytes: Uint8Array, extra: Record<string, string> = {}) {
    const { key } = await repo().prepareUpload(ctx, { folderId, fileName, size: bytes.length });
    await writeLocalObject(key, bytes);
    const input = newDocumentInput.parse({ key, fileName, folderId, categoryId, title: `Judul ${fileName}`, confidentiality: 'internal', tags: 'Gudang, penerimaan , gudang', ...extra });
    return { key, ...(await repo().createFromUpload(ctx, input)) };
  }

  it('prepares uploads only with Kontribusi, allowed types, size and quota', async () => {
    const s = await setup();
    await expect(repo().prepareUpload(s.reader, { folderId: s.folder.id, fileName: 'a.pdf', size: 10 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(repo().prepareUpload(s.staff, { folderId: s.folder.id, fileName: 'a.exe', size: 10 })).rejects.toBeInstanceOf(DomainError);
    await expect(repo().prepareUpload(s.staff, { folderId: s.folder.id, fileName: 'a.pdf', size: 26 * 1024 * 1024 })).rejects.toBeInstanceOf(DomainError); // > 25 MB
    await testDb().update(tenants).set({ storageQuotaMb: 10 }).where(eq(tenants.id, s.a.tenant.id));
    await expect(repo().prepareUpload(s.staff, { folderId: s.folder.id, fileName: 'a.pdf', size: 11 * 1024 * 1024 })).rejects.toBeInstanceOf(DomainError); // quota
    const { key } = await repo().prepareUpload(s.staff, { folderId: s.folder.id, fileName: 'SOP Gudang (v1).pdf', size: 10 });
    expect(key).toMatch(new RegExp(`^${s.a.tenant.id}/${s.staff.userId}/[0-9a-f-]{36}/SOP-Gudang-v1\\.pdf$`));
  });

  it('creates numbered draft documents with extracted, searchable text, tags and audit', async () => {
    const s = await setup();
    const first = await upload(s.staff, s.folder.id, s.cat.id, 'sop.pdf', samplePdf('SOP Penerimaan Barang', ['Perjanjian pemeriksaan barang masuk gudang.']));
    const second = await upload(s.staff, s.folder.id, s.cat.id, 'formulir.docx', sampleDocx('Formulir', ['Isi formulir.']));
    expect([first.number, second.number]).toEqual([`SOP-${year}-0001`, `SOP-${year}-0002`]);
    const [doc] = await testDb().select().from(documents).where(eq(documents.id, first.id));
    expect(doc).toMatchObject({ ownerId: s.staff.userId, departmentId: s.gdg.id, latestVersionNo: 1, currentVersionId: null });
    const [v] = await testDb().select().from(documentVersions).where(eq(documentVersions.documentId, first.id));
    expect(v).toMatchObject({ versionNo: 1, status: 'draft', mimeType: 'application/pdf', fileName: 'sop.pdf', storageKey: first.key });
    expect(v!.sha256).toMatch(/^[0-9a-f]{64}$/);
    const [text] = await testDb().select().from(documentTexts).where(eq(documentTexts.versionId, v!.id));
    expect(text!.content).toContain('SOP Penerimaan Barang');
    expect(text!.searchVector).toContain("'janji'");
    const detail = await repo().get(s.staff, first.id);
    expect(detail).toMatchObject({ status: 'draft', tags: ['gudang', 'penerimaan'], level: 'contribute' });
    const log = await testDb().select().from(auditEvents).where(and(eq(auditEvents.action, 'document.upload'), eq(auditEvents.entityId, first.id)));
    expect(log[0]!.details).toMatchObject({ number: first.number, version: 1, fileName: 'sop.pdf' });
  });

  it('rejects a file whose content does not match its type and deletes it; keys of other users are refused', async () => {
    const s = await setup();
    const { key } = await repo().prepareUpload(s.staff, { folderId: s.folder.id, fileName: 'palsu.pdf', size: 20 });
    await writeLocalObject(key, new TextEncoder().encode('ini bukan pdf sama sekali'));
    const input = newDocumentInput.parse({ key, fileName: 'palsu.pdf', folderId: s.folder.id, categoryId: s.cat.id, title: 'Palsu', confidentiality: 'internal' });
    await expect(repo().createFromUpload(s.staff, input)).rejects.toBeInstanceOf(DomainError);
    expect(await readObject(key, 1e6)).toBeNull(); // removed
    const other = await repo().prepareUpload(s.mgr, { folderId: s.folder.id, fileName: 'a.pdf', size: 20 });
    await writeLocalObject(other.key, samplePdf('x', ['y']));
    await expect(repo().createFromUpload(s.staff, { ...input, key: other.key })).rejects.toBeInstanceOf(DomainError); // not the staff's key
    expect(await testDb().select().from(documents)).toHaveLength(0);
  });

  it('readers only see effective documents; opening a file is audited and follows the same policy', async () => {
    const s = await setup();
    const d = await upload(s.staff, s.folder.id, s.cat.id, 'sop.pdf', samplePdf('SOP', ['Isi']));
    await expect(repo().get(s.reader, d.id)).rejects.toBeInstanceOf(NotFoundError); // draft only, reader has Lihat
    expect(await repo().listInFolder(s.reader, s.folder.id)).toEqual([]);
    expect((await repo().listInFolder(s.mgr, s.folder.id)).map((x) => [x.number, x.status])).toEqual([[d.number, 'draft']]);
    const [v] = await testDb().select().from(documentVersions).where(eq(documentVersions.documentId, d.id));
    await expect(repo().openVersion(s.reader, v!.id, 'view')).rejects.toBeInstanceOf(NotFoundError);
    // Approve it directly (D5 builds the workflow): now readers see and open it.
    await testDb().update(documentVersions).set({ status: 'approved', decidedBy: s.mgr.userId, decidedAt: new Date() }).where(eq(documentVersions.id, v!.id));
    await testDb().update(documents).set({ currentVersionId: v!.id }).where(eq(documents.id, d.id));
    expect((await repo().get(s.reader, d.id)).status).toBe('effective');
    expect(await repo().openVersion(s.reader, v!.id, 'download')).toMatchObject({ storageKey: d.key, fileName: 'sop.pdf' });
    await repo().openVersion(s.reader, v!.id, 'view');
    const actions = (await testDb().select({ a: auditEvents.action, actor: auditEvents.actorId }).from(auditEvents).where(eq(auditEvents.entityId, d.id))).map((r) => `${r.a}:${r.actor === s.reader.userId}`);
    expect(actions).toEqual(expect.arrayContaining(['document.download:true', 'document.view:true']));
    const b = await seedTenant('B');
    await expect(repo().get(b.owner, d.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(repo().openVersion(b.owner, v!.id, 'download')).rejects.toBeInstanceOf(NotFoundError);
  });
});
