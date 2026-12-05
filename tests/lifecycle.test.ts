import { existsSync, mkdtempSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { auditEvents, categories, departments, documentVersions, documents, notifications, users } from '@/db/schema';
import { addDays, todayWib } from '@/lib/dates';
import { dashboardRepo } from '@/modules/dashboard/repository';
import { documentsRepo } from '@/modules/documents/repository';
import { documentSearchParams, newDocumentInput } from '@/modules/documents/schema';
import { writeLocalObject } from '@/modules/files/storage';
import { foldersRepo } from '@/modules/folders/repository';
import { lifecycleRepo } from '@/modules/lifecycle/repository';
import { reviewRepo } from '@/modules/reviews/repository';
import { DomainError, ForbiddenError, NotFoundError, type TenantContext } from '@/modules/shared/policy';
import { closeTestDb, hasTestDb, resetDb, testDb } from './support/db';
import { seedTenant } from './support/fixtures';

const dir = mkdtempSync(path.join(tmpdir(), 'dms-lifecycle-'));
beforeAll(() => { process.env.LOCAL_STORAGE_DIR = dir; });
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

describe.skipIf(!hasTestDb)('lifecycle: expiry, archive, trash, dashboard (DMS-FR-015/016/017)', () => {
  beforeEach(async () => { await resetDb(); });
  afterAll(async () => { await closeTestDb(); });
  const docs = () => documentsRepo(testDb());
  const life = () => lifecycleRepo(testDb());
  const today = todayWib();
  let n = 0;

  async function setup() {
    const a = await seedTenant('A', ['owner', 'manager', 'staff', 'staff']);
    const [owner, mgr, staff, reader] = a.all as [TenantContext, TenantContext, TenantContext, TenantContext];
    const [gdg] = await testDb().insert(departments).values({ tenantId: a.tenant.id, name: 'Gudang' }).returning();
    for (const c of [mgr, staff]) await testDb().update(users).set({ departmentId: gdg!.id }).where(eq(users.id, c.userId));
    const folder = await foldersRepo(testDb()).create(owner, null, { name: 'Gudang', departmentId: gdg!.id });
    await foldersRepo(testDb()).setGrant(owner, folder.id, { principal: `user:${reader.userId}`, level: 'view' });
    const [cat] = await testDb().insert(categories).values({ tenantId: a.tenant.id, code: 'SOP', name: 'SOP' }).returning();
    async function make(title: string, opts: { expiry?: string; effective?: boolean; by?: TenantContext } = {}) {
      const by = opts.by ?? staff;
      const text = `${title} isi ${++n}`;
      const { key } = await docs().prepareUpload(by, { folderId: folder.id, fileName: 'isi.txt', size: text.length });
      await writeLocalObject(key, new TextEncoder().encode(text));
      const d = await docs().createFromUpload(by, newDocumentInput.parse({ key, fileName: 'isi.txt', folderId: folder.id, categoryId: cat!.id, title, confidentiality: 'internal', expiryDate: opts.expiry ?? '' }));
      if (opts.effective !== false) {
        const [v] = await testDb().update(documentVersions).set({ status: 'approved', decidedBy: by.userId === mgr.userId ? owner.userId : mgr.userId, decidedAt: new Date() })
          .where(eq(documentVersions.documentId, d.id)).returning();
        await testDb().update(documents).set({ currentVersionId: v!.id }).where(eq(documents.id, d.id));
      }
      return { ...d, key };
    }
    return { a, owner, mgr, staff, reader, folder, make };
  }
  const reminders = async (ctx: TenantContext) => (await testDb().select().from(notifications)
    .where(and(eq(notifications.userId, ctx.userId), eq(notifications.kind, 'expiry_reminder'))))
    .map((r) => `${(r.details as { title: string }).title}:${(r.details as { days: number }).days}`).sort();

  it('shows Kedaluwarsa after the expiry date and reminds the document owner at 60, 30 and 7 days, once each', async () => {
    const s = await setup();
    await s.make('A45', { expiry: addDays(today, 45) });
    await s.make('B20', { expiry: addDays(today, 20) });
    await s.make('C3', { expiry: addDays(today, 3) });
    await s.make('D90', { expiry: addDays(today, 90) });
    const past = await s.make('E-lewat', { expiry: addDays(today, -1) });
    const arsip = await s.make('F-arsip', { expiry: addDays(today, 10) });
    await testDb().update(documents).set({ archivedAt: new Date() }).where(eq(documents.id, arsip.id));
    await s.make('G-draf', { expiry: addDays(today, 5), effective: false });

    await life().ensureExpiryReminders(s.staff, today);
    await life().ensureExpiryReminders(s.staff, today);
    expect(await reminders(s.staff)).toEqual(['A45:60', 'B20:30', 'C3:7']);
    await life().ensureExpiryReminders(s.mgr, today);
    expect(await reminders(s.mgr)).toEqual([]); // only the document owner
    await life().ensureExpiryReminders(s.staff, addDays(today, 30)); // A45 now 15 days away, D90 60
    expect(await reminders(s.staff)).toEqual(['A45:30', 'A45:60', 'B20:30', 'C3:7', 'D90:60']);

    expect((await docs().get(s.reader, past.id)).status).toBe('expired');
    expect((await docs().get(s.reader, arsip.id)).status).toBe('archived');
    const find = async (ctx: TenantContext, status: string) => (await docs().search(ctx, documentSearchParams.parse({ status }))).rows.map((r) => r.title);
    expect(await find(s.reader, 'expired')).toEqual(['E-lewat']);
    expect((await find(s.reader, 'effective')).sort()).toEqual(['A45', 'B20', 'C3', 'D90']);
  });

  it('archives effective documents only (Kelola), freezes them, and needs them archived before the trash', async () => {
    const s = await setup();
    const doc = await s.make('SOP Arsip');
    const draft = await s.make('Draf Saja', { effective: false });
    await expect(life().archive(s.staff, doc.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(life().archive(s.mgr, draft.id)).rejects.toBeInstanceOf(DomainError);
    await expect(life().trash(s.staff, doc.id)).rejects.toBeInstanceOf(DomainError); // effective: archive first

    // An open draft blocks archiving.
    const { key } = await docs().prepareVersionUpload(s.staff, doc.id, { fileName: 'isi.txt', size: 9 });
    await writeLocalObject(key, new TextEncoder().encode('versi dua'));
    const v2 = await docs().createVersion(s.staff, doc.id, { key, fileName: 'isi.txt', changeNote: 'Revisi' });
    await expect(life().archive(s.mgr, doc.id)).rejects.toBeInstanceOf(DomainError);
    await docs().discardDraft(s.staff, v2.id);

    await life().archive(s.mgr, doc.id);
    const got = await docs().get(s.staff, doc.id);
    expect([got.status, got.can.edit, got.can.newVersion, got.can.unarchive, got.can.trash]).toEqual(['archived', false, false, false, true]);
    await expect(docs().updateMetadata(s.staff, doc.id, { title: 'Baru', description: null, confidentiality: 'internal', effectiveDate: null, expiryDate: null, tags: [] }))
      .rejects.toBeInstanceOf(DomainError);
    await expect(docs().prepareVersionUpload(s.staff, doc.id, { fileName: 'x.txt', size: 3 })).rejects.toBeInstanceOf(DomainError);
    expect((await docs().get(s.reader, doc.id)).status).toBe('archived'); // still readable
    await expect(life().trash(s.reader, doc.id)).rejects.toBeInstanceOf(ForbiddenError);
    await life().unarchive(s.mgr, doc.id);
    expect((await docs().get(s.staff, doc.id)).status).toBe('effective');

    // A version in review must be withdrawn before the trash.
    const v1 = (await testDb().select().from(documentVersions).where(eq(documentVersions.documentId, draft.id)))[0]!;
    await reviewRepo(testDb()).submit(s.staff, v1.id, s.mgr.userId);
    await expect(life().trash(s.staff, draft.id)).rejects.toBeInstanceOf(DomainError);
  });

  it('trash: hidden everywhere, restorable for 30 days by the document owner or owner/admin, purged by owner/admin only', async () => {
    const s = await setup();
    const doc = await s.make('Draf Lama', { effective: false });
    const keep = await s.make('Tetap');
    await life().trash(s.staff, doc.id);
    await expect(docs().get(s.staff, doc.id)).rejects.toBeInstanceOf(NotFoundError);
    expect((await docs().search(s.owner, documentSearchParams.parse({}))).rows.map((r) => r.title)).toEqual(['Tetap']);
    expect((await life().trashList(s.staff)).map((r) => r.title)).toEqual(['Draf Lama']);
    expect(await life().trashList(s.mgr)).toEqual([]); // not the document owner, not owner/admin
    expect((await life().trashList(s.owner)).map((r) => [r.title, r.canPurge])).toEqual([['Draf Lama', true]]);
    await expect(life().restore(s.mgr, doc.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(life().restore(s.staff, doc.id, new Date(Date.now() + 31 * 86_400_000))).rejects.toBeInstanceOf(DomainError);
    await life().restore(s.staff, doc.id);
    expect((await docs().get(s.staff, doc.id)).status).toBe('draft');

    await life().trash(s.staff, doc.id);
    await testDb().insert(notifications).values({ tenantId: s.a.tenant.id, userId: s.mgr.userId, kind: 'new_version', entityType: 'document', entityId: doc.id });
    await expect(life().purge(s.staff, doc.id)).rejects.toBeInstanceOf(ForbiddenError);
    await life().purge(s.owner, doc.id);
    expect(await testDb().select().from(documents).where(eq(documents.id, doc.id))).toEqual([]);
    expect(await testDb().select().from(documentVersions).where(eq(documentVersions.documentId, doc.id))).toEqual([]);
    expect(await testDb().select().from(notifications).where(eq(notifications.entityId, doc.id))).toEqual([]);
    expect(existsSync(path.join(dir, doc.key))).toBe(false);
    expect(existsSync(path.join(dir, keep.key))).toBe(true);
    const actions = (await testDb().select({ a: auditEvents.action }).from(auditEvents).where(eq(auditEvents.entityId, doc.id))).map((r) => r.a);
    expect(actions).toEqual(expect.arrayContaining(['document.trash', 'document.restore', 'document.purge']));
  });

  it('housekeeping empties the trash after 30 days and removes uploads never saved, for owner/admin only', async () => {
    const s = await setup();
    const old = await s.make('Lama', { effective: false });
    const recent = await s.make('Baru', { effective: false });
    for (const d of [old, recent]) await life().trash(s.staff, d.id);
    await testDb().update(documents).set({ deletedAt: new Date(Date.now() - 31 * 86_400_000) }).where(eq(documents.id, old.id));
    const orphan = (await docs().prepareUpload(s.staff, { folderId: s.folder.id, fileName: 'yatim.txt', size: 5 })).key;
    await writeLocalObject(orphan, new TextEncoder().encode('yatim'));
    const fresh = (await docs().prepareUpload(s.staff, { folderId: s.folder.id, fileName: 'baru.txt', size: 4 })).key;
    await writeLocalObject(fresh, new TextEncoder().encode('baru'));
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000);
    for (const k of [orphan, recent.key]) utimesSync(path.join(dir, k), twoDaysAgo, twoDaysAgo);

    expect(await life().housekeeping(s.mgr)).toEqual({ purged: 0, orphans: 0 });
    expect(await life().housekeeping(s.owner)).toEqual({ purged: 1, orphans: 1 });
    expect((await life().trashList(s.owner)).map((r) => r.title)).toEqual(['Baru']);
    expect([existsSync(path.join(dir, orphan)), existsSync(path.join(dir, fresh)), existsSync(path.join(dir, recent.key)), existsSync(path.join(dir, old.key))])
      .toEqual([false, true, true, false]);
    const [purge] = await testDb().select().from(auditEvents).where(and(eq(auditEvents.entityId, old.id), eq(auditEvents.action, 'document.purge')));
    expect(purge!.details).toMatchObject({ auto: true, days: 30 });
  });

  it('dashboard counts per category and status, expiring soon and recent documents under the access policy', async () => {
    const s = await setup();
    await s.make('Segera', { expiry: addDays(today, 10) });
    await s.make('Nanti', { expiry: addDays(today, 50) });
    await s.make('Lewat', { expiry: addDays(today, -3) });
    await s.make('Draf', { effective: false });
    const reader = await dashboardRepo(testDb()).overview(s.reader, today);
    expect([reader.total, reader.totals]).toEqual([3, { effective: 2, expired: 1 }]); // drafts are not for readers
    expect(reader.expiring.rows.map((r) => r.title)).toEqual(['Segera', 'Nanti']);
    expect(reader.storage).toBeNull();
    const owner = await dashboardRepo(testDb()).overview(s.owner, today);
    expect(owner.categories).toEqual([expect.objectContaining({ name: 'SOP', total: 4, counts: { effective: 2, expired: 1, draft: 1 } })]);
    expect(owner.recent[0]!.title).toBe('Draf');
    expect(owner.storage!.usedBytes).toBeGreaterThan(0);
  });
});
