import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, todayWib } from '@/lib/dates';
import { dashboardRepo } from '@/modules/dashboard/repository';
import { documentsRepo } from '@/modules/documents/repository';
import { documentSearchParams, documentStatus } from '@/modules/documents/schema';
import { extractText } from '@/modules/files/extract';
import { sniff } from '@/modules/files/sniff';
import { putObject, readObject } from '@/modules/files/storage';
import { reviewRepo } from '@/modules/reviews/repository';
import type { TenantContext } from '@/modules/shared/policy';
import { buildDemoData, type DemoData } from '../scripts/demo-data';
import { insertDemoData } from '../scripts/demo-insert';
import { closeTestDb, hasTestDb, resetDb, testDb } from './support/db';

const NOW = new Date('2026-12-06T03:00:00Z');
const TODAY = todayWib(NOW);

describe('demo data (DMS-FR-023)', () => {
  const d = buildDemoData(NOW, 'x');
  const statusOf = (doc: DemoData['documents'][number]) => {
    const cur = d.current.find((c) => c.documentId === doc.id)?.versionId ?? null;
    const latest = d.versions.filter((v) => v.documentId === doc.id).sort((a, b) => b.versionNo - a.versionNo)[0]!;
    return documentStatus(cur, latest.status!, { archivedAt: doc.archivedAt ?? null, expiryDate: doc.expiryDate ?? null }, TODAY);
  };

  it('covers every status, trash, expiry reminders and confidentiality level', () => {
    expect(d.documents.length).toBeGreaterThanOrEqual(60);
    const live = d.documents.filter((x) => !x.deletedAt);
    const statuses = new Set(live.map(statusOf));
    expect([...statuses].sort()).toEqual(['archived', 'draft', 'effective', 'expired', 'in_review', 'rejected']);
    expect(d.documents.filter((x) => x.deletedAt).length).toBeGreaterThanOrEqual(2);
    const soon = live.filter((x) => statusOf(x) === 'effective' && x.expiryDate && x.expiryDate <= addDays(TODAY, 60));
    expect(soon.length).toBeGreaterThanOrEqual(5);
    expect(new Set(d.documents.map((x) => x.confidentiality))).toEqual(new Set(['internal', 'restricted', 'confidential']));
    expect(new Set(d.versions.map((v) => v.status))).toEqual(new Set(['draft', 'in_review', 'approved', 'rejected', 'superseded']));
    expect(d.versions.some((v) => v.restoredFrom === 1)).toBe(true);
    expect(d.documentGrants.length).toBeGreaterThan(0);
  });

  it('keeps the invariants the database and the workflow rely on', () => {
    expect(new Set(d.documents.map((x) => x.number)).size).toBe(d.documents.length);
    for (const doc of d.documents) {
      const vs = d.versions.filter((v) => v.documentId === doc.id);
      expect(vs.length).toBe(doc.latestVersionNo);
      expect(vs.filter((v) => v.status === 'draft' || v.status === 'in_review').length).toBeLessThanOrEqual(1);
      if (doc.expiryDate && doc.effectiveDate) expect(doc.expiryDate >= doc.effectiveDate).toBe(true);
    }
    for (const v of d.versions) {
      expect(v.storageKey.startsWith(`${d.tenant.id}/`)).toBe(true);
      expect(v.decidedBy ?? null).not.toBe(v.uploadedBy);
      expect(v.reviewerId ?? null).not.toBe(v.uploadedBy);
      expect(v.createdAt!.getTime()).toBeLessThan(NOW.getTime());
      if (v.decidedAt) expect(v.decidedAt.getTime()).toBeLessThan(NOW.getTime());
    }
    const keys = new Set(d.files.map((f) => f.key));
    expect(d.versions.every((v) => keys.has(v.storageKey))).toBe(true);
    expect(JSON.stringify(d.audit)).not.toMatch(/password|https?:\/\//i);
  });

  it('generates real PDF and DOCX files whose text the app extracts', async () => {
    for (const ext of ['pdf', 'docx'] as const) {
      const f = d.files.find((x) => x.key.endsWith(`.${ext}`))!;
      const v = d.versions.find((x) => x.storageKey === f.key)!;
      const kind = sniff(f.body, v.fileName);
      expect(kind).toBe(ext);
      const text = await extractText(kind!, f.body);
      const sentence = d.texts.find((t) => t.versionId === v.id)!.content.split('\n\n')[1]!;
      expect(text!.content.replace(/\s+/g, ' ')).toContain(sentence.slice(0, 60));
    }
  });
});

describe.skipIf(!hasTestDb)('demo data in the database', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dms-demo-'));
  beforeAll(() => { process.env.LOCAL_STORAGE_DIR = dir; });
  afterAll(async () => { rmSync(dir, { recursive: true, force: true }); await closeTestDb(); });
  beforeEach(async () => { await resetDb(); });

  it('inserts, and the access policy, search, reviews and dashboard work on it', async () => {
    const d = buildDemoData(new Date(), 'x');
    await insertDemoData(testDb(), d);
    for (const f of d.files.slice(0, 3)) await putObject(f.key, f.body, f.contentType);
    expect(await readObject(d.files[0]!.key, 1_000_000)).toEqual(d.files[0]!.body);
    const ctx = (email: string): TenantContext => { const u = d.users.find((x) => x.email.startsWith(email))!; return { tenantId: d.tenant.id, userId: u.id, role: u.role! }; };
    const owner = ctx('rahmat'), agus = ctx('agus'), admin = ctx('sari'), yuliana = ctx('yuliana');
    const search = (c: TenantContext, q = '') => documentsRepo(testDb()).search(c, documentSearchParams.parse({ q }), 200);
    const all = await search(owner);
    expect(all.total).toBe(d.documents.filter((x) => !x.deletedAt).length);
    const mine = await search(agus);
    expect(mine.total).toBeLessThan(all.total);
    expect(mine.rows.some((r) => r.confidentiality === 'confidential')).toBe(false);
    expect(mine.rows.some((r) => r.title.startsWith('SPT Masa PPN'))).toBe(false); // Terbatas in Keuangan
    expect((await search(yuliana)).rows.some((r) => r.title === 'Rencana Strategis Penjualan 2027')).toBe(true); // appointed
    expect((await search(owner, 'hadiah')).rows.map((r) => r.title)).toContain('Kode Etik dan Perilaku Karyawan'); // added in v2, the version in force
    expect((await reviewRepo(testDb()).queue(admin)).length).toBeGreaterThan(0);
    const dash = await dashboardRepo(testDb()).overview(owner);
    expect(dash.expiring.total).toBeGreaterThanOrEqual(5);
  });
});
