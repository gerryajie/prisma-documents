import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { categories, departments, documentVersions, documents, users } from '@/db/schema';
import { documentsRepo } from '@/modules/documents/repository';
import { newDocumentInput } from '@/modules/documents/schema';
import { writeLocalObject } from '@/modules/files/storage';
import { foldersRepo } from '@/modules/folders/repository';
import { integrationSearch, receiveHrDepartments, tokensRepo } from '@/modules/integrations/repository';
import { orgRepo } from '@/modules/org/repository';
import { DomainError, ForbiddenError, type TenantContext } from '@/modules/shared/policy';
import { closeTestDb, hasTestDb, resetDb, testDb } from './support/db';
import { seedTenant } from './support/fixtures';

const dir = mkdtempSync(path.join(tmpdir(), 'dms-integrations-'));
beforeAll(() => { process.env.LOCAL_STORAGE_DIR = dir; });
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

describe.skipIf(!hasTestDb)('PRS-ARC-002 A4/C4: Documents integration', () => {
  beforeEach(async () => { await resetDb(); });
  afterAll(async () => { await closeTestDb(); });
  const db = () => testDb();
  const enc = (s: string) => new TextEncoder().encode(s);

  async function setup() {
    const a = await seedTenant('A', ['owner', 'manager', 'staff']);
    const [owner, mgr, staff] = a.all as [TenantContext, TenantContext, TenantContext];
    const raw = await tokensRepo(db()).create(owner, 'HebatAI CRM');
    const f = foldersRepo(db());
    const umum = await f.create(owner, null, { name: 'Umum' });
    const direksi = await f.create(owner, null, { name: 'Direksi' });
    await f.setGrant(owner, umum.id, { principal: `user:${staff.userId}`, level: 'view' });
    const [cat] = await db().insert(categories).values({ tenantId: a.tenant.id, code: 'KTR', name: 'Kontrak' }).returning();
    const make = async (folderId: string, title: string) => {
      const { key } = await documentsRepo(db()).prepareUpload(owner, { folderId, fileName: 'isi.txt', size: 4 });
      await writeLocalObject(key, enc('isi.'));
      const d = await documentsRepo(db()).createFromUpload(owner, newDocumentInput.parse({ key, fileName: 'isi.txt', folderId, categoryId: cat!.id, title, confidentiality: 'internal' }));
      const [v] = await db().update(documentVersions).set({ status: 'approved', decidedBy: mgr.userId, decidedAt: new Date() }).where(eq(documentVersions.documentId, d.id)).returning();
      await db().update(documents).set({ currentVersionId: v!.id }).where(eq(documents.id, d.id));
      return d;
    };
    const umumDoc = await make(umum.id, 'Kontrak Servis AC Gedung');
    const direksiDoc = await make(direksi.id, 'Kontrak Sewa Kantor Direksi');
    const email = async (ctx: TenantContext) => (await db().select({ e: users.email }).from(users).where(eq(users.id, ctx.userId)))[0]!.e;
    return { a, owner, mgr, staff, raw, umumDoc, direksiDoc, email };
  }

  it('C4: searches on behalf of a user by email, with that user\'s access only', async () => {
    const { owner, staff, raw, umumDoc, direksiDoc, email } = await setup();
    expect((await integrationSearch(null, { q: 'kontrak', asEmail: 'x@y.example' }, db())).status).toBe(401);
    expect((await integrationSearch(raw, { q: 'kontrak' }, db())).status).toBe(400);
    const asOwner = await integrationSearch(raw, { q: 'kontrak', asEmail: (await email(owner)).toUpperCase() }, db());
    expect((asOwner.body as { results: { id: string }[] }).results.map((r) => r.id).sort()).toEqual([umumDoc.id, direksiDoc.id].sort());
    const asStaff = await integrationSearch(raw, { q: 'kontrak', asEmail: await email(staff) }, db());
    expect((asStaff.body as { results: { id: string; number: string; title: string; category: string }[] }).results).toEqual([
      expect.objectContaining({ id: umumDoc.id, title: 'Kontrak Servis AC Gedung', category: 'Kontrak' }),
    ]);
    expect((await integrationSearch(raw, { q: 'kontrak', asEmail: 'orang-lain@contoh.example' }, db())).body).toEqual({ results: [], reason: 'no_account' });
    // a token of another organisation sees nothing of this one
    const b = await seedTenant('B', ['owner']);
    const rawB = await tokensRepo(db()).create(b.owner, 'HebatAI CRM');
    expect((await integrationSearch(rawB, { q: 'kontrak', asEmail: await email(owner) }, db())).body).toEqual({ results: [], reason: 'no_account' });
  });

  it('A4: departments from HebatAI HR are created, linked by name, renamed, and removed or detached', async () => {
    const { a, owner, mgr, raw } = await setup();
    const t = a.tenant.id;
    await orgRepo(db()).createDepartment(owner, { name: 'keuangan' });
    const [teknik] = await db().insert(departments).values({ tenantId: t, name: 'Teknik' }).returning();
    const ref = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
    expect((await receiveHrDepartments(raw, { departments: [{ ref: ref(1), name: '' }] }, db())).status).toBe(400);
    const first = await receiveHrDepartments(raw, { departments: [{ ref: ref(1), name: 'Keuangan' }, { ref: ref(2), name: 'Gudang' }, { ref: ref(3), name: 'Penjualan' }] }, db());
    expect(first.body).toEqual({ created: 2, renamed: 0, linked: 1, removed: 0, detached: 0 });
    const rows = async () => (await db().select({ name: departments.name, key: departments.sourceKey }).from(departments).where(eq(departments.tenantId, t))).sort((x, y) => x.name.localeCompare(y.name));
    expect(await rows()).toEqual([
      { name: 'Gudang', key: `hr-department:${ref(2)}` }, { name: 'keuangan', key: `hr-department:${ref(1)}` },
      { name: 'Penjualan', key: `hr-department:${ref(3)}` }, { name: 'Teknik', key: null },
    ]);
    // names of HR departments change in HR only
    const [gudang] = await db().select().from(departments).where(eq(departments.sourceKey, `hr-department:${ref(2)}`));
    await expect(orgRepo(db()).updateDepartment(owner, gudang!.id, { name: 'Logistik' })).rejects.toBeInstanceOf(DomainError);
    // Gudang is used by a user; Penjualan is not. Both disappear from HR; Keuangan renamed to Teknik (taken locally).
    await db().update(users).set({ departmentId: gudang!.id }).where(eq(users.id, mgr.userId));
    const second = await receiveHrDepartments(raw, { departments: [{ ref: ref(1), name: 'Teknik' }] }, db());
    expect(second.body).toEqual({ created: 0, renamed: 1, linked: 0, removed: 1, detached: 1 });
    expect(await rows()).toEqual([
      { name: 'Gudang', key: null }, { name: 'Teknik', key: null }, { name: 'Teknik (HR 2)', key: `hr-department:${ref(1)}` },
    ]);
    expect(teknik).toBeTruthy();
  });

  it('tokens: owner only', async () => {
    const { mgr } = await setup();
    await expect(tokensRepo(db()).create(mgr, 'x')).rejects.toBeInstanceOf(ForbiddenError);
  });
});
