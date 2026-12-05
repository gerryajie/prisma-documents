import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { auditEvents, categories, departments, documentVersions, documents, notifications, users } from '@/db/schema';
import en from '@/i18n/messages/en';
import { createTranslator } from '@/i18n/translate';
import { documentsRepo } from '@/modules/documents/repository';
import { describeNotification } from '@/modules/notifications/labels';
import { newDocumentInput } from '@/modules/documents/schema';
import { writeLocalObject } from '@/modules/files/storage';
import { foldersRepo } from '@/modules/folders/repository';
import { reviewRepo } from '@/modules/reviews/repository';
import { DomainError, ForbiddenError, NotFoundError, type TenantContext } from '@/modules/shared/policy';
import { samplePdf } from '../scripts/sample-files';
import { closeTestDb, hasTestDb, resetDb, testDb } from './support/db';
import { seedTenant } from './support/fixtures';

const dir = mkdtempSync(path.join(tmpdir(), 'dms-reviews-'));
beforeAll(() => { process.env.LOCAL_STORAGE_DIR = dir; });
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

describe.skipIf(!hasTestDb)('reviews: Draf → Ditinjau → Berlaku / Ditolak, queue, notifications, follow (DMS-FR-011/018/019/020)', () => {
  beforeEach(async () => { await resetDb(); });
  afterAll(async () => { await closeTestDb(); });
  const docs = () => documentsRepo(testDb());
  const reviews = () => reviewRepo(testDb());

  async function setup() {
    const a = await seedTenant('A', ['owner', 'manager', 'staff', 'staff', 'staff', 'manager']);
    const [owner, mgr, staff, colleague, reader, outsider] = a.all as [TenantContext, TenantContext, TenantContext, TenantContext, TenantContext, TenantContext];
    const [gdg] = await testDb().insert(departments).values({ tenantId: a.tenant.id, name: 'Gudang' }).returning();
    const [keu] = await testDb().insert(departments).values({ tenantId: a.tenant.id, name: 'Keuangan' }).returning();
    for (const c of [mgr, staff, colleague]) await testDb().update(users).set({ departmentId: gdg!.id }).where(eq(users.id, c.userId));
    await testDb().update(users).set({ departmentId: keu!.id }).where(eq(users.id, outsider.userId));
    const folder = await foldersRepo(testDb()).create(owner, null, { name: 'Gudang', departmentId: gdg!.id });
    await foldersRepo(testDb()).setGrant(owner, folder.id, { principal: `user:${reader.userId}`, level: 'view' });
    const [cat] = await testDb().insert(categories).values({ tenantId: a.tenant.id, code: 'SOP', name: 'SOP' }).returning();
    const bytes = samplePdf('SOP Penerimaan', ['Barang diperiksa di dok.']);
    const { key } = await docs().prepareUpload(staff, { folderId: folder.id, fileName: 'sop.pdf', size: bytes.length });
    await writeLocalObject(key, bytes);
    const doc = await docs().createFromUpload(staff, newDocumentInput.parse({ key, fileName: 'sop.pdf', folderId: folder.id, categoryId: cat!.id, title: 'SOP Penerimaan', confidentiality: 'internal' }));
    return { a, owner, mgr, staff, colleague, reader, outsider, folder, doc };
  }
  const version = async (documentId: string, versionNo: number) =>
    (await testDb().select().from(documentVersions).where(and(eq(documentVersions.documentId, documentId), eq(documentVersions.versionNo, versionNo))))[0]!;
  const inbox = async (ctx: TenantContext) => (await testDb().select().from(notifications).where(eq(notifications.userId, ctx.userId)))
    .map((n) => `${n.kind}:${(n.details as { version?: number }).version}`).sort();
  async function newVersion(ctx: TenantContext, documentId: string, text: string) {
    const bytes = samplePdf('SOP Penerimaan', [text]);
    const { key } = await docs().prepareVersionUpload(ctx, documentId, { fileName: 'sop.pdf', size: bytes.length });
    await writeLocalObject(key, bytes);
    return docs().createVersion(ctx, documentId, { key, fileName: 'sop.pdf', changeNote: 'Revisi' });
  }

  it('offers eligible reviewers only (Kelola on the document, not the uploader), the department manager first', async () => {
    const s = await setup();
    const v1 = await version(s.doc.id, 1);
    const options = await reviews().reviewerOptions(s.staff, v1.id);
    expect(options.map((o) => o.id).sort()).toEqual([s.owner.userId, s.mgr.userId].sort()); // not staff, reader or the Keuangan manager
    expect(options.find((o) => o.isDefault)?.id).toBe(s.mgr.userId);
    await expect(reviews().submit(s.staff, v1.id, s.outsider.userId)).rejects.toBeInstanceOf(DomainError);
    await expect(reviews().submit(s.colleague, v1.id, s.mgr.userId)).rejects.toBeInstanceOf(ForbiddenError); // neither uploader nor Kelola
    await expect(reviews().submit(s.reader, v1.id, s.mgr.userId)).rejects.toBeInstanceOf(NotFoundError); // a draft-only document is invisible to readers
  });

  it('submits to one reviewer, who alone decides; rejection needs a reason and notifies the uploader', async () => {
    const s = await setup();
    const v1 = await version(s.doc.id, 1);
    await reviews().submit(s.staff, v1.id, s.mgr.userId);
    expect(await version(s.doc.id, 1)).toMatchObject({ status: 'in_review', reviewerId: s.mgr.userId, submittedBy: s.staff.userId });
    expect(await inbox(s.mgr)).toEqual(['review_requested:1']);
    expect((await reviews().queue(s.mgr)).map((r) => [r.number, r.versionNo, r.isNew])).toEqual([[s.doc.number, 1, true]]);
    expect([await reviews().pendingCount(s.mgr), await reviews().pendingCount(s.owner)]).toEqual([1, 0]);
    expect((await reviews().mySubmissions(s.staff)).map((r) => r.reviewerName)).toEqual([expect.any(String)]);
    await expect(reviews().submit(s.staff, v1.id, s.mgr.userId)).rejects.toBeInstanceOf(DomainError);
    await expect(reviews().approve(s.owner, v1.id, null)).rejects.toBeInstanceOf(ForbiddenError); // not the assigned reviewer
    expect((await docs().get(s.mgr, s.doc.id)).review).toMatchObject({ decide: true, submit: false });

    await reviews().reject(s.mgr, v1.id, 'Lampiran formulir belum ada');
    expect(await version(s.doc.id, 1)).toMatchObject({ status: 'rejected', decidedBy: s.mgr.userId, decisionNote: 'Lampiran formulir belum ada' });
    expect((await docs().get(s.staff, s.doc.id)).status).toBe('rejected');
    const [n] = await testDb().select().from(notifications).where(and(eq(notifications.userId, s.staff.userId), eq(notifications.kind, 'version_rejected')));
    expect(n!.details).toMatchObject({ version: 1, note: 'Lampiran formulir belum ada' });
    expect(describeNotification(createTranslator('en', en), { ...n!, actorName: 'Budi' })).toEqual({ title: 'Budi rejected version 1', detail: 'Lampiran formulir belum ada' });
    expect(await reviews().queue(s.mgr)).toEqual([]);
    await expect(reviews().approve(s.mgr, v1.id, null)).rejects.toBeInstanceOf(DomainError); // already decided
  });

  it('withdraws, reassigns (owner/admin only) and approves; the previous version is superseded; owner and followers hear of it', async () => {
    const s = await setup();
    const v1 = await version(s.doc.id, 1);
    await reviews().submit(s.staff, v1.id, s.mgr.userId);
    await reviews().approve(s.mgr, v1.id, 'Sesuai');
    expect((await docs().get(s.reader, s.doc.id)).status).toBe('effective'); // readers see it now
    expect(await inbox(s.staff)).toEqual(['version_approved:1']);
    await reviews().setFollowing(s.reader, s.doc.id, true);
    expect((await docs().get(s.reader, s.doc.id)).following).toBe(true);

    const v2 = await newVersion(s.colleague, s.doc.id, 'Barang diperiksa dan difoto.');
    await reviews().submit(s.colleague, v2.id, s.mgr.userId);
    await expect(reviews().withdraw(s.reader, v2.id)).rejects.toBeInstanceOf(NotFoundError); // the review is invisible to readers
    await reviews().withdraw(s.colleague, v2.id);
    expect(await version(s.doc.id, 2)).toMatchObject({ status: 'draft', reviewerId: null, submittedAt: null });
    await reviews().submit(s.colleague, v2.id, s.mgr.userId);
    await expect(reviews().reassign(s.mgr, v2.id, s.owner.userId)).rejects.toBeInstanceOf(ForbiddenError);
    await reviews().reassign(s.owner, v2.id, s.owner.userId);
    await expect(reviews().approve(s.mgr, v2.id, null)).rejects.toBeInstanceOf(ForbiddenError);
    await reviews().approve(s.owner, v2.id, null);

    expect([(await version(s.doc.id, 1)).status, (await version(s.doc.id, 2)).status]).toEqual(['superseded', 'approved']);
    const [doc] = await testDb().select().from(documents).where(eq(documents.id, s.doc.id));
    expect(doc!.currentVersionId).toBe(v2.id);
    expect(await inbox(s.colleague)).toEqual(['version_approved:2']); // uploader and submitter
    expect(await inbox(s.staff)).toEqual(['new_version:2', 'version_approved:1']); // document owner
    expect(await inbox(s.reader)).toEqual(['new_version:2']); // follower
    const actions = (await testDb().select({ a: auditEvents.action }).from(auditEvents).where(eq(auditEvents.entityId, s.doc.id))).map((r) => r.a);
    expect(actions).toEqual(expect.arrayContaining(['document.submit', 'document.approve', 'document.withdraw', 'document.reviewer_change']));
  });

  it('a manager who uploaded a version cannot review it; the database refuses it too', async () => {
    const s = await setup();
    const v1 = await version(s.doc.id, 1);
    await reviews().submit(s.staff, v1.id, s.mgr.userId);
    await reviews().approve(s.mgr, v1.id, null);
    const v2 = await newVersion(s.mgr, s.doc.id, 'Revisi oleh manajer.');
    expect((await reviews().reviewerOptions(s.mgr, v2.id)).map((o) => o.id)).toEqual([s.owner.userId]);
    await expect(reviews().submit(s.mgr, v2.id, s.mgr.userId)).rejects.toBeInstanceOf(DomainError);
    await expect(testDb().update(documentVersions).set({ status: 'in_review', reviewerId: s.mgr.userId, submittedBy: s.mgr.userId, submittedAt: new Date() })
      .where(eq(documentVersions.id, v2.id))).rejects.toThrow();
    const b = await seedTenant('B');
    await expect(reviews().approve(b.owner, v2.id, null)).rejects.toBeInstanceOf(NotFoundError);
    await expect(reviews().setFollowing(b.owner, s.doc.id, true)).rejects.toBeInstanceOf(NotFoundError);
  });
});
