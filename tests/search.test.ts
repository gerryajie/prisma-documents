import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { categories, departments, documentVersions, documents, users } from '@/db/schema';
import { documentsRepo } from '@/modules/documents/repository';
import { documentSearchParams, newDocumentInput } from '@/modules/documents/schema';
import { writeLocalObject } from '@/modules/files/storage';
import { foldersRepo } from '@/modules/folders/repository';
import type { TenantContext } from '@/modules/shared/policy';
import { closeTestDb, hasTestDb, resetDb, testDb } from './support/db';
import { seedTenant } from './support/fixtures';

const dir = mkdtempSync(path.join(tmpdir(), 'dms-search-'));
beforeAll(() => { process.env.LOCAL_STORAGE_DIR = dir; });
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

describe.skipIf(!hasTestDb)('search: full text, metadata, filters, access policy (DMS-FR-014/021/022)', () => {
  beforeEach(async () => { await resetDb(); });
  afterAll(async () => { await closeTestDb(); });
  const repo = () => documentsRepo(testDb());
  const enc = (s: string) => new TextEncoder().encode(s);

  async function setup() {
    const a = await seedTenant('A', ['owner', 'manager', 'staff', 'staff']);
    const [owner, mgr, staff, reader] = a.all as [TenantContext, TenantContext, TenantContext, TenantContext];
    const [gdg] = await testDb().insert(departments).values({ tenantId: a.tenant.id, name: 'Gudang' }).returning();
    for (const c of [mgr, staff]) await testDb().update(users).set({ departmentId: gdg!.id }).where(eq(users.id, c.userId));
    const f = foldersRepo(testDb());
    const gudang = await f.create(owner, null, { name: 'Gudang', departmentId: gdg!.id });
    const sop = await f.create(owner, gudang.id, { name: 'SOP Gudang' });
    const keuangan = await f.create(owner, null, { name: 'Keuangan' });
    await f.setGrant(owner, gudang.id, { principal: `user:${reader.userId}`, level: 'view' });
    const [sopCat] = await testDb().insert(categories).values({ tenantId: a.tenant.id, code: 'SOP', name: 'SOP' }).returning();
    const [ktr] = await testDb().insert(categories).values({ tenantId: a.tenant.id, code: 'KTR', name: 'Kontrak' }).returning();
    async function make(ctx: TenantContext, folderId: string, categoryId: string, title: string, text: string, extra: Record<string, string> = {}, effective = true) {
      const { key } = await repo().prepareUpload(ctx, { folderId, fileName: 'isi.txt', size: text.length });
      await writeLocalObject(key, enc(text));
      const d = await repo().createFromUpload(ctx, newDocumentInput.parse({ key, fileName: 'isi.txt', folderId, categoryId, title, confidentiality: 'internal', ...extra }));
      if (effective) {
        const [v] = await testDb().update(documentVersions).set({ status: 'approved', decidedBy: owner.userId === ctx.userId ? mgr.userId : owner.userId, decidedAt: new Date() })
          .where(eq(documentVersions.documentId, d.id)).returning();
        await testDb().update(documents).set({ currentVersionId: v!.id }).where(eq(documents.id, d.id));
      }
      return d;
    }
    const penerimaan = await make(staff, sop.id, sopCat!.id, 'SOP Penerimaan Barang', 'Perjanjian pemeriksaan barang masuk gudang.\nSuhu dicatat setiap pagi.', { tags: 'gudang, penerimaan', expiryDate: '2027-03-31' });
    const kontrak = await make(owner, keuangan.id, ktr!.id, 'Kontrak Distribusi', 'This distribution agreement covers deliveries.', { description: 'Mitra logistik Jawa' });
    const draf = await make(staff, gudang.id, sopCat!.id, 'Draf SOP Retur', 'Kata unik xylofon hanya di draf.', {}, false);
    const rahasia = await make(staff, gudang.id, sopCat!.id, 'Gaji Gudang', 'Daftar gaji xylofon rahasia.', { confidentiality: 'confidential' });
    // An effective document with a newer draft: search reads the version in force.
    const berlaku = await make(staff, gudang.id, sopCat!.id, 'SOP Bongkar Muat', 'Versi berlaku tentang bongkar.');
    const { key } = await repo().prepareVersionUpload(staff, berlaku.id, { fileName: 'isi.txt', size: 30 });
    await writeLocalObject(key, enc('Versi draf menyebut zebra.'));
    await repo().createVersion(staff, berlaku.id, { key, fileName: 'isi.txt', changeNote: 'Draf baru' });
    return { owner, mgr, staff, reader, gudang, sop, keuangan, sopCat: sopCat!, docs: { penerimaan, kontrak, draf, rahasia, berlaku } };
  }
  const find = async (ctx: TenantContext, params: Record<string, string>) => {
    const r = await repo().search(ctx, documentSearchParams.parse(params));
    return { total: r.total, titles: r.rows.map((x) => x.title), rows: r.rows };
  };

  it('matches content by Indonesian and English stems, number, tags and description; marks snippets', async () => {
    const s = await setup();
    const hit = await find(s.reader, { q: 'perjanjian' }); // stored as the stem "janji"
    expect(hit.titles).toEqual(['SOP Penerimaan Barang']);
    expect(hit.rows[0]!.snippet).toMatch(/\u0002Perjanjian\u0003/);
    expect((await find(s.owner, { q: 'agreements' })).titles).toEqual(['Kontrak Distribusi']);
    expect((await find(s.owner, { q: s.docs.kontrak.number })).titles).toEqual(['Kontrak Distribusi']);
    expect((await find(s.owner, { q: 'logistik' })).titles).toEqual(['Kontrak Distribusi']);
    expect((await find(s.reader, { q: 'penerimaan' })).titles).toEqual(['SOP Penerimaan Barang']);
    expect((await find(s.owner, { q: 'barang' })).titles[0]).toBe('SOP Penerimaan Barang'); // title match ranks first
  });

  it('never returns what the caller may not open: drafts for readers, other folders, Rahasia, draft text of an effective document', async () => {
    const s = await setup();
    expect((await find(s.reader, { q: 'xylofon' })).total).toBe(0);
    expect((await find(s.staff, { q: 'xylofon' })).titles.sort()).toEqual(['Draf SOP Retur', 'Gaji Gudang']); // his draft and his own Rahasia document
    expect((await find(s.mgr, { q: 'xylofon' })).titles).toEqual(['Draf SOP Retur']); // Rahasia: not the manager
    expect((await find(s.owner, { q: 'xylofon' })).titles.sort()).toEqual(['Draf SOP Retur', 'Gaji Gudang']);
    expect((await find(s.reader, { q: 'kontrak' })).total).toBe(0); // Keuangan is not his
    expect((await find(s.reader, { q: 'zebra' })).total).toBe(0);
    expect((await find(s.reader, { q: 'bongkar' })).titles).toEqual(['SOP Bongkar Muat']);
    expect((await find(s.reader, {})).titles.sort()).toEqual(['SOP Bongkar Muat', 'SOP Penerimaan Barang']);
  });

  it('filters by folder (with or without subfolders), status, confidentiality, owner, category and dates; sorts and pages', async () => {
    const s = await setup();
    expect((await find(s.owner, { folder: s.gudang.id })).total).toBe(4);
    expect((await find(s.owner, { folder: s.gudang.id, sub: '0' })).total).toBe(3);
    expect((await find(s.owner, { status: 'draft' })).titles).toEqual(['Draf SOP Retur']);
    expect((await find(s.owner, { status: 'effective', folder: s.sop.id })).titles).toEqual(['SOP Penerimaan Barang']);
    expect((await find(s.owner, { confidentiality: 'confidential' })).titles).toEqual(['Gaji Gudang']);
    expect((await find(s.owner, { owner: s.owner.userId })).titles).toEqual(['Kontrak Distribusi']);
    expect((await find(s.owner, { category: s.sopCat.id })).total).toBe(4);
    expect((await find(s.owner, { dateField: 'expiry', from: '2027-01-01', to: '2027-12-31' })).titles).toEqual(['SOP Penerimaan Barang']);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
    expect((await find(s.owner, { from: today })).total).toBe(5);
    expect((await find(s.owner, { to: '2000-01-01' })).total).toBe(0);
    const byNumber = await find(s.owner, { sort: 'number' });
    expect(byNumber.rows.map((r) => r.number)).toEqual([...byNumber.rows.map((r) => r.number)].sort());
    const page2 = await repo().search(s.owner, documentSearchParams.parse({ sort: 'title', page: '2' }), 2);
    expect([page2.total, page2.rows.map((r) => r.title)]).toEqual([5, ['Kontrak Distribusi', 'SOP Bongkar Muat']]);
    expect(documentSearchParams.parse({ status: 'nonsense', folder: 'x', from: '31-12-2027' })).toMatchObject({ status: undefined, folder: undefined, from: undefined });
  });

  it('header search finds visible folders by name, prefix matches first', async () => {
    const s = await setup();
    expect((await repo().searchFolders(s.reader, 'gud')).rows.map((f) => [f.name, f.path])).toEqual([['Gudang', ''], ['SOP Gudang', 'Gudang']]);
    expect((await repo().searchFolders(s.reader, 'keu')).total).toBe(0);
    expect((await repo().searchFolders(s.owner, 'keu')).rows.map((f) => f.name)).toEqual(['Keuangan']);
    expect((await repo().searchFolders(s.owner, 'k')).total).toBe(0); // at least 2 characters
  });
});
