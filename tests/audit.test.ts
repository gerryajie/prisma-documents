import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { asc } from 'drizzle-orm';
import { auditEvents, categories, departments, documentVersions, documents, users } from '@/db/schema';
import en from '@/i18n/messages/en';
import { createTranslator } from '@/i18n/translate';
import { describeChange } from '@/modules/audit/describe';
import { auditListParams, auditRepo } from '@/modules/audit/repository';
import { documentsRepo } from '@/modules/documents/repository';
import { newDocumentInput } from '@/modules/documents/schema';
import { writeLocalObject } from '@/modules/files/storage';
import { foldersRepo } from '@/modules/folders/repository';
import { lifecycleRepo } from '@/modules/lifecycle/repository';
import { reviewRepo } from '@/modules/reviews/repository';
import { DomainError, ForbiddenError, NotFoundError, type TenantContext } from '@/modules/shared/policy';
import { closeTestDb, hasTestDb, resetDb, testDb } from './support/db';
import { seedTenant } from './support/fixtures';

const dir = mkdtempSync(path.join(tmpdir(), 'dms-audit-'));
beforeAll(() => { process.env.LOCAL_STORAGE_DIR = dir; });
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

describe.skipIf(!hasTestDb)('audit and direct appointments (DMS-FR-012/024)', () => {
  beforeEach(async () => { await resetDb(); });
  afterAll(async () => { await closeTestDb(); });
  const docs = () => documentsRepo(testDb());
  const log = () => auditRepo(testDb());

  async function setup() {
    const a = await seedTenant('A', ['owner', 'manager', 'staff', 'staff', 'admin']);
    const [owner, mgr, staff, outsider, admin] = a.all as [TenantContext, TenantContext, TenantContext, TenantContext, TenantContext];
    const [gdg] = await testDb().insert(departments).values({ tenantId: a.tenant.id, name: 'Gudang' }).returning();
    for (const c of [mgr, staff]) await testDb().update(users).set({ departmentId: gdg!.id }).where(eq(users.id, c.userId));
    const folder = await foldersRepo(testDb()).create(owner, null, { name: 'Gudang', departmentId: gdg!.id });
    const [cat] = await testDb().insert(categories).values({ tenantId: a.tenant.id, code: 'SOP', name: 'SOP' }).returning();
    const text = 'Daftar gaji gudang.';
    const { key } = await docs().prepareUpload(staff, { folderId: folder.id, fileName: 'gaji.txt', size: text.length });
    await writeLocalObject(key, new TextEncoder().encode(text));
    const doc = await docs().createFromUpload(staff, newDocumentInput.parse({ key, fileName: 'gaji.txt', folderId: folder.id, categoryId: cat!.id, title: 'Gaji Gudang', confidentiality: 'confidential' }));
    return { a, owner, mgr, staff, outsider, admin, folder, doc };
  }
  const names = async (ctx: TenantContext) => (await testDb().select({ id: users.id, name: users.name }).from(users).where(eq(users.id, ctx.userId)))[0]!.name;

  it('appoints readers on a Rahasia document (document owner or Kelola), effective versions only, audited', async () => {
    const s = await setup();
    const [v1] = await testDb().select().from(documentVersions).where(eq(documentVersions.documentId, s.doc.id));
    const reviews = reviewRepo(testDb());
    await reviews.submit(s.staff, v1!.id, s.owner.userId);
    await reviews.approve(s.owner, v1!.id, null);
    await expect(docs().get(s.mgr, s.doc.id)).rejects.toBeInstanceOf(NotFoundError); // Rahasia: not the manager
    await expect(docs().get(s.outsider, s.doc.id)).rejects.toBeInstanceOf(NotFoundError);

    const list = await docs().appointees(s.staff, s.doc.id); // the document owner manages appointments
    expect(list!.candidates.map((c) => c.id).sort()).toEqual([s.mgr.userId, s.outsider.userId].sort()); // not owner/admin, not himself
    await expect(docs().appoint(s.staff, s.doc.id, s.admin.userId)).rejects.toBeInstanceOf(DomainError);
    await docs().appoint(s.staff, s.doc.id, s.outsider.userId);
    await docs().appoint(s.staff, s.doc.id, s.outsider.userId); // idempotent, audited once
    expect((await docs().get(s.outsider, s.doc.id)).level).toBe('view');
    await expect(docs().appoint(s.outsider, s.doc.id, s.mgr.userId)).rejects.toBeInstanceOf(ForbiddenError); // a reader cannot appoint others
    expect(await docs().appointees(s.outsider, s.doc.id)).toBeNull();
    expect((await docs().appointees(s.owner, s.doc.id))!.rows.map((r) => r.userId)).toEqual([s.outsider.userId]);

    await docs().unappoint(s.owner, s.doc.id, s.outsider.userId);
    await expect(docs().get(s.outsider, s.doc.id)).rejects.toBeInstanceOf(NotFoundError);
    const changes = (await testDb().select().from(auditEvents).where(eq(auditEvents.action, 'document.access_change')).orderBy(asc(auditEvents.createdAt))).map((r) => r.details);
    const outsiderName = await names(s.outsider);
    expect(changes).toEqual([
      expect.objectContaining({ principal: outsiderName, level: 'view', change: 'grant' }),
      expect.objectContaining({ principal: outsiderName, from: 'view', change: 'revoke' }),
    ]);
    const t = createTranslator('en', en);
    expect(describeChange(t, 'document.access_change', changes[1]!)).toBe(`${outsiderName} (appointed directly) · View → revoked`);
    // A manager with Kelola on the folder, appointed on a Rahasia document, only reads it (DMS-D-018).
    await docs().appoint(s.owner, s.doc.id, s.mgr.userId);
    const mgrView = await docs().get(s.mgr, s.doc.id);
    expect([mgrView.level, mgrView.can.edit, mgrView.can.appoint]).toEqual(['view', false, false]);
    expect(await docs().appointees(s.mgr, s.doc.id)).toBeNull();
  });

  it('records the whole life of a document and filters by document, activity, user and date; owner/admin only', async () => {
    const s = await setup();
    const [v1] = await testDb().select().from(documentVersions).where(eq(documentVersions.documentId, s.doc.id));
    await docs().updateMetadata(s.staff, s.doc.id, { title: 'Gaji Gudang 2027', description: null, confidentiality: 'confidential', effectiveDate: null, expiryDate: null, tags: [] });
    await reviewRepo(testDb()).submit(s.staff, v1!.id, s.owner.userId);
    await reviewRepo(testDb()).approve(s.owner, v1!.id, 'Sesuai');
    await docs().openVersion(s.admin, v1!.id, 'view');
    await docs().openVersion(s.admin, v1!.id, 'download');
    await docs().appoint(s.owner, s.doc.id, s.mgr.userId);
    await lifecycleRepo(testDb()).archive(s.owner, s.doc.id);
    await lifecycleRepo(testDb()).trash(s.owner, s.doc.id);
    await lifecycleRepo(testDb()).restore(s.staff, s.doc.id);

    const trail = await log().list(s.owner, auditListParams.parse({ document: s.doc.id }), 50);
    expect(trail.rows.map((r) => r.action).reverse()).toEqual([
      'document.upload', 'document.update', 'document.submit', 'document.approve', 'document.view', 'document.download',
      'document.access_change', 'document.archive', 'document.trash', 'document.restore',
    ]);
    expect(trail.document).toMatchObject({ number: s.doc.number, title: 'Gaji Gudang 2027' });
    const only = async (params: Record<string, string>) => (await log().list(s.admin, auditListParams.parse({ document: s.doc.id, ...params }), 50)).rows.map((r) => r.action).sort();
    expect(await only({ group: 'read' })).toEqual(['document.download', 'document.view']);
    expect((await log().list(s.owner, auditListParams.parse({ document: s.doc.id }), 50, { changesOnly: true })).rows.map((r) => r.action)).not.toContain('document.view');
    expect(await only({ group: 'review' })).toEqual(['document.approve', 'document.submit']);
    expect(await only({ group: 'lifecycle' })).toEqual(['document.archive', 'document.restore', 'document.trash']);
    expect(await only({ actor: s.staff.userId })).toEqual(['document.restore', 'document.submit', 'document.update', 'document.upload']);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
    expect((await only({ from: today, to: today })).length).toBe(10);
    expect(await only({ to: '2000-01-01' })).toEqual([]);
    expect(auditListParams.parse({ group: 'nonsense', actor: 'x', from: '1/1/2027' })).toMatchObject({ group: undefined, actor: undefined, from: undefined });

    await expect(log().list(s.mgr, auditListParams.parse({}))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(log().actorOptions(s.staff)).rejects.toBeInstanceOf(ForbiddenError);
    const b = await seedTenant('B');
    expect((await log().list(b.owner, auditListParams.parse({ document: s.doc.id }))).rows).toEqual([]); // other tenant
  });

  it('a purged document keeps its trail, labelled from the recorded details', async () => {
    const s = await setup();
    await lifecycleRepo(testDb()).trash(s.staff, s.doc.id);
    await lifecycleRepo(testDb()).purge(s.owner, s.doc.id);
    expect(await testDb().select().from(documents).where(eq(documents.id, s.doc.id))).toEqual([]);
    const all = await log().list(s.owner, auditListParams.parse({ entity: 'document' }), 50);
    const purge = all.rows.find((r) => r.action === 'document.purge')!;
    expect([purge.href, purge.liveLabel, purge.details]).toEqual([null, null, expect.objectContaining({ number: s.doc.number, title: 'Gaji Gudang' })]);
    expect(all.rows.filter((r) => r.entityId === s.doc.id).map((r) => r.action).sort()).toEqual(['document.purge', 'document.trash', 'document.upload']);
  });
});
