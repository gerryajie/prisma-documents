/**
 * Pure builder for the Documents demo dataset (DMS-FR-023): the same FICTIONAL distributor as the CRM, Inventory,
 * Procurement, Projects and HR demos, "PT Nusantara Niaga Distribusi". Names and emails (reserved `.example` TLD) are
 * invented. Organisation, team, departments, categories, folders with grants, about 65 documents (generated PDF and
 * DOCX files) with versions in every status, tags, followers, appointments, notifications and an audit trail.
 * No database or storage access here: the seed writes `files` to storage and inserts the rows.
 */
import { createHash, randomUUID } from 'node:crypto';
import type {
  auditEvents, categories, departments, documentCounters, documentFollowers, documentGrants, documentTags, documentTexts, documentVersions, documents,
  folderGrants, folders, notifications, tenants, users, VersionMetadata,
} from '../src/db/schema';
import { addDays, todayWib } from '../src/lib/dates';
import { MIME } from '../src/modules/files/sniff';
import { DEFAULT_CATEGORIES } from '../src/modules/org/defaults';
import { DOCS, FOLDERS, type DeptKey, type DocSpec, type Story, type UserKey } from './demo-content';
import { sampleDocx, samplePdf } from './sample-files';

type Row<T extends { $inferInsert: unknown }> = T['$inferInsert'];
type WithId<T extends { $inferInsert: unknown }> = Row<T> & { id: string };
export interface DemoFile { key: string; body: Uint8Array; contentType: string }
export interface DemoData {
  tenant: WithId<typeof tenants>;
  users: WithId<typeof users>[];
  departments: WithId<typeof departments>[];
  categories: WithId<typeof categories>[];
  folders: WithId<typeof folders>[];
  folderGrants: Row<typeof folderGrants>[];
  /** Inserted without `currentVersionId` (circular reference); `current` sets it afterwards. */
  documents: WithId<typeof documents>[];
  versions: WithId<typeof documentVersions>[];
  current: { documentId: string; versionId: string }[];
  texts: Row<typeof documentTexts>[];
  tags: Row<typeof documentTags>[];
  documentGrants: Row<typeof documentGrants>[];
  followers: Row<typeof documentFollowers>[];
  notifications: Row<typeof notifications>[];
  counters: Row<typeof documentCounters>[];
  audit: Row<typeof auditEvents>[];
  /** One stored object per distinct file (a restored version reuses its original's key). */
  files: DemoFile[];
}

export const DEMO_TENANT_NAME = 'PT Nusantara Niaga Distribusi';
export const DEMO_DOMAIN = 'nusantaraniaga.example';
export const DEMO_OWNER_EMAIL = `rahmat@${DEMO_DOMAIN}`;
const HOUR = 3_600_000, DAY = 24 * HOUR;

/** mulberry32: small seeded PRNG so every run produces the same dataset shape. */
export function prng(seed: number) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!;
  return { next, int, pick };
}

const DEPARTMENTS: readonly { key: DeptKey; name: string }[] = [
  { key: 'sdm', name: 'SDM & Umum' }, { key: 'keu', name: 'Keuangan' }, { key: 'jual', name: 'Penjualan' },
  { key: 'gdg', name: 'Gudang & Logistik' }, { key: 'prj', name: 'Proyek & Teknik' },
];

// Owner and admin are the same people as in the other demos; Sari administers the document archive.
const TEAM: readonly { key: UserKey; name: string; email: string; role: 'owner' | 'admin' | 'manager' | 'staff'; dept: DeptKey | null }[] = [
  { key: 'owner', name: 'Rahmat Hidayat', email: DEMO_OWNER_EMAIL, role: 'owner', dept: null },
  { key: 'admin', name: 'Sari Wulandari', email: `sari@${DEMO_DOMAIN}`, role: 'admin', dept: 'sdm' },
  { key: 'hendra', name: 'Hendra Wijaya', email: `hendra@${DEMO_DOMAIN}`, role: 'manager', dept: 'jual' },
  { key: 'lestari', name: 'Dewi Lestari', email: `lestari@${DEMO_DOMAIN}`, role: 'manager', dept: 'gdg' },
  { key: 'yuliana', name: 'Yuliana Hartono', email: `yuliana@${DEMO_DOMAIN}`, role: 'manager', dept: 'keu' },
  { key: 'agus', name: 'Agus Setiawan', email: `agus@${DEMO_DOMAIN}`, role: 'staff', dept: 'jual' },
  { key: 'rina', name: 'Rina Marlina', email: `rina@${DEMO_DOMAIN}`, role: 'staff', dept: 'gdg' },
  { key: 'andi', name: 'Andi Saputra', email: `andi@${DEMO_DOMAIN}`, role: 'staff', dept: 'keu' },
  { key: 'fitri', name: 'Fitri Handayani', email: `fitri@${DEMO_DOMAIN}`, role: 'staff', dept: 'sdm' },
];
/** Emails of the fixed demo team (used by the seed to find the previous demo tenant). */
export const DEMO_TEAM_EMAILS = (): string[] => TEAM.map((t) => t.email);

/** Who decides a version uploaded by whom (never the uploader; a manager or the admin/owner above them). */
const REVIEWER: Record<UserKey, UserKey> = {
  owner: 'admin', admin: 'owner', hendra: 'owner', lestari: 'owner', yuliana: 'owner', agus: 'hendra', rina: 'lestari', andi: 'yuliana', fitri: 'admin',
};

type VStatus = 'draft' | 'in_review' | 'approved' | 'rejected' | 'superseded';
const STORY: Record<Story, VStatus[]> = {
  ok: ['approved'], ok2: ['superseded', 'approved'], ok3: ['superseded', 'superseded', 'approved'], review: ['in_review'], draft: ['draft'],
  rejected: ['rejected'], 'ok+draft': ['approved', 'draft'], 'ok+review': ['approved', 'in_review'], 'ok2+draft': ['superseded', 'approved', 'draft'],
  restored: ['superseded', 'superseded', 'approved'],
};

const slug = (title: string) => title.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80);
const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

export function buildDemoData(now: Date, passwordHash: string, seed = 20261205, ownerLogin?: { email: string; name: string }): DemoData {
  const r = prng(seed);
  const tenantId = randomUUID();
  const today = todayWib(now);
  const created = new Date(now.getTime() - 760 * DAY);
  /** A moment `days` ago during office hours, never later than an hour ago. */
  const at = (days: number) => new Date(Math.min(now.getTime() - HOUR, now.getTime() - days * DAY + r.int(-3, 3) * HOUR));
  const later = (d: Date, hours: number) => new Date(Math.min(now.getTime() - HOUR / 2, d.getTime() + hours * HOUR));

  const deptId = Object.fromEntries(DEPARTMENTS.map((d) => [d.key, randomUUID()])) as Record<DeptKey, string>;
  const deptName = Object.fromEntries(DEPARTMENTS.map((d) => [d.key, d.name])) as Record<DeptKey, string>;
  const users = TEAM.map((u) => ({
    id: randomUUID(), tenantId, email: u.key === 'owner' && ownerLogin ? ownerLogin.email : u.email, name: u.key === 'owner' && ownerLogin ? ownerLogin.name : u.name,
    passwordHash, role: u.role, departmentId: u.dept ? deptId[u.dept] : null, isActive: true, mustChangePassword: false,
    lastLoginAt: new Date(now.getTime() - r.int(1, 72) * HOUR), createdAt: created,
  }));
  const uid = Object.fromEntries(TEAM.map((t, i) => [t.key, users[i]!.id])) as Record<UserKey, string>;
  const uname = Object.fromEntries(TEAM.map((t, i) => [t.key, users[i]!.name])) as Record<UserKey, string>;
  const cats = DEFAULT_CATEGORIES.map((c) => ({ id: randomUUID(), tenantId, code: c.code as string, name: c.name as string, createdAt: created }));
  const catId = Object.fromEntries(cats.map((c) => [c.code, c.id])) as Record<string, string>;
  const audit: Row<typeof auditEvents>[] = [{ tenantId, actorId: uid.owner, action: 'tenant.create', entityType: 'tenant', entityId: tenantId, details: { name: DEMO_TENANT_NAME }, createdAt: created }];

  // Folders (parents are listed before their children) and grants.
  const folderRows: WithId<typeof folders>[] = [];
  const folderGrantRows: Row<typeof folderGrants>[] = [];
  const folderByKey = new Map<string, { id: string; name: string; dept: DeptKey | null; depth: number }>();
  for (const [i, f] of FOLDERS.entries()) {
    const parent = f.parent ? folderByKey.get(f.parent)! : null;
    const id = randomUUID(), at0 = new Date(created.getTime() + (i + 1) * HOUR);
    const dept = f.dept ?? parent?.dept ?? null;
    folderByKey.set(f.key, { id, name: f.name, dept, depth: parent ? parent.depth + 1 : 1 });
    folderRows.push({ id, tenantId, parentId: parent?.id ?? null, name: f.name, departmentId: f.dept ? deptId[f.dept] : null, depth: parent ? parent.depth + 1 : 1, createdBy: uid.owner, createdAt: at0, updatedAt: at0 });
    audit.push({ tenantId, actorId: uid.owner, action: 'folder.create', entityType: 'folder', entityId: id, details: { name: f.name, parent: parent?.name ?? null }, createdAt: at0 });
    for (const g of f.grants ?? []) {
      folderGrantRows.push({ tenantId, folderId: id, departmentId: g.dept ? deptId[g.dept] : null, userId: g.user ? uid[g.user] : null, level: g.level, createdAt: at0 });
      audit.push({ tenantId, actorId: uid.owner, action: 'folder.access_change', entityType: 'folder', entityId: id,
        details: { name: f.name, principal: g.dept ? deptName[g.dept] : uname[g.user!], level: g.level, from: null }, createdAt: new Date(at0.getTime() + 60_000) });
    }
  }

  // Document numbers: per category and year (WIB) of creation, in creation order.
  const createdAt = new Map<DocSpec, Date>(DOCS.map((d) => [d, at(d.ago)]));
  const numbers = new Map<DocSpec, string>();
  const counterMap = new Map<string, number>();
  for (const d of [...DOCS].sort((a, b) => createdAt.get(a)!.getTime() - createdAt.get(b)!.getTime())) {
    const year = Number(todayWib(createdAt.get(d)!).slice(0, 4));
    const k = `${d.cat}:${year}`;
    const n = (counterMap.get(k) ?? 0) + 1;
    counterMap.set(k, n);
    numbers.set(d, `${d.cat}-${year}-${String(n).padStart(4, '0')}`);
  }
  const counters = [...counterMap].map(([k, value]) => { const [code, year] = k.split(':'); return { tenantId, categoryId: catId[code!]!, year: Number(year), value }; });

  const out: Pick<DemoData, 'documents' | 'versions' | 'current' | 'texts' | 'tags' | 'documentGrants' | 'followers' | 'notifications' | 'files'> = {
    documents: [], versions: [], current: [], texts: [], tags: [], documentGrants: [], followers: [], notifications: [], files: [],
  };
  for (const spec of DOCS) {
    const docId = randomUUID(), number = numbers.get(spec)!, t0 = createdAt.get(spec)!;
    const folder = folderByKey.get(spec.folder)!;
    const owner = spec.by, reviewer = REVIEWER[spec.by];
    const conf = spec.conf ?? 'internal';
    const plan = STORY[spec.story];
    const format = spec.format ?? 'pdf';
    const expiryDate = spec.expiry === undefined ? null : addDays(today, spec.expiry);
    const label = (v: number) => ({ number, title: spec.title, version: v });
    const versionIds: string[] = [];
    const keys: { key: string; sha: string; size: number; fileName: string; content: string }[] = [];
    let effectiveDate: string | null = null, currentVersionId: string | null = null, lastEvent = t0;
    const metaOf = (): VersionMetadata => ({ title: spec.title, description: spec.description ?? null, confidentiality: conf, effectiveDate, expiryDate, tags: [...spec.tags].sort() });

    plan.forEach((status, i) => {
      const no = i + 1, open = status === 'draft' || status === 'in_review';
      const ago = i === 0 ? spec.ago : open ? Math.min(r.int(1, 6), spec.ago - 1) : Math.max(1, Math.round(spec.ago - (i * spec.ago) / plan.length));
      const vAt = i === 0 ? t0 : at(ago);
      const restore = spec.story === 'restored' && no === 3;
      let file = keys[0]!;
      if (!restore) {
        const paragraphs = [...spec.body, ...(spec.changes ?? []).slice(0, i).map((c) => c.add).filter(Boolean)];
        const body = format === 'docx' ? sampleDocx(spec.title, paragraphs) : samplePdf(spec.title, paragraphs);
        const fileName = `${slug(spec.title)}${no > 1 ? `_v${no}` : ''}.${format}`;
        const key = `${tenantId}/${uid[owner]}/${randomUUID()}/${fileName}`;
        out.files.push({ key, body, contentType: MIME[format] });
        file = { key, sha: sha256(body), size: body.length, fileName, content: [spec.title, ...paragraphs].join('\n\n') };
      }
      keys.push(file);
      const changeNote = i === 0 ? (spec.story === 'draft' || spec.story === 'review' ? null : 'Versi awal') : spec.changes?.[i - 1]?.note ?? null;
      const submitted = status === 'draft' ? null : later(vAt, r.int(1, 20));
      const decided = status === 'approved' || status === 'superseded' || status === 'rejected' ? later(submitted!, r.int(4, 40)) : null;
      if (status === 'approved' || status === 'superseded') effectiveDate ??= todayWib(decided!);
      const id = randomUUID();
      versionIds.push(id);
      out.versions.push({
        id, tenantId, documentId: docId, versionNo: no, storageKey: file.key, fileName: file.fileName, mimeType: MIME[format], sizeBytes: file.size, sha256: file.sha,
        changeNote, status, uploadedBy: uid[owner], submittedAt: submitted, submittedBy: submitted ? uid[owner] : null, reviewerId: submitted ? uid[reviewer] : null,
        decidedBy: decided ? uid[reviewer] : null, decidedAt: decided, decisionNote: status === 'rejected' ? spec.rejectNote ?? null : null,
        metadata: metaOf(), restoredFrom: restore ? 1 : null, createdAt: vAt,
      });
      out.texts.push({ tenantId, versionId: id, content: file.content, truncated: false });
      if (status === 'approved') currentVersionId = id;

      // Trail: upload, submission, decision.
      const fileDetails = { ...label(no), fileName: file.fileName };
      audit.push(i === 0
        ? { tenantId, actorId: uid[owner], action: 'document.upload', entityType: 'document', entityId: docId, details: fileDetails, createdAt: vAt }
        : restore ? { tenantId, actorId: uid[owner], action: 'document.version_restore', entityType: 'document', entityId: docId, details: { ...fileDetails, from: 1, reason: changeNote }, createdAt: vAt }
          : { tenantId, actorId: uid[owner], action: 'document.version_upload', entityType: 'document', entityId: docId, details: { ...fileDetails, reason: changeNote }, createdAt: vAt });
      if (submitted) audit.push({ tenantId, actorId: uid[owner], action: 'document.submit', entityType: 'document', entityId: docId, details: { ...label(no), reviewer: uname[reviewer] }, createdAt: submitted });
      if (decided) {
        audit.push(status === 'rejected'
          ? { tenantId, actorId: uid[reviewer], action: 'document.reject', entityType: 'document', entityId: docId, details: { ...label(no), reason: spec.rejectNote }, createdAt: decided }
          : { tenantId, actorId: uid[reviewer], action: 'document.approve', entityType: 'document', entityId: docId, details: { ...fileDetails, reason: null }, createdAt: decided });
      }
      lastEvent = decided ?? submitted ?? vAt;

      // Notifications as the review workflow sends them (DMS-FR-019), recent ones only.
      const recent = (d: Date) => now.getTime() - d.getTime() < 45 * DAY;
      const read = (d: Date) => (now.getTime() - d.getTime() > 7 * DAY ? later(d, 6) : null);
      if (status === 'in_review') out.notifications.push({ tenantId, userId: uid[reviewer], kind: 'review_requested', actorId: uid[owner], entityType: 'document', entityId: docId, details: label(no), createdAt: submitted! });
      if (status === 'rejected') out.notifications.push({ tenantId, userId: uid[owner], kind: 'version_rejected', actorId: uid[reviewer], entityType: 'document', entityId: docId, details: { ...label(no), note: spec.rejectNote }, createdAt: decided! });
      if (status === 'approved' && recent(decided!)) {
        out.notifications.push({ tenantId, userId: uid[owner], kind: 'version_approved', actorId: uid[reviewer], entityType: 'document', entityId: docId, details: label(no), readAt: read(decided!), createdAt: decided! });
        if (no > 1) for (const f of spec.followers ?? []) if (f !== owner) out.notifications.push({ tenantId, userId: uid[f], kind: 'new_version', actorId: uid[reviewer], entityType: 'document', entityId: docId, details: label(no), readAt: read(decided!), createdAt: decided! });
      }
    });

    // Reads of documents in force: previews and downloads by the people involved (DMS-FR-024).
    if (currentVersionId) {
      const cur = out.versions.find((v) => v.id === currentVersionId)!;
      for (let k = r.int(1, 4); k > 0; k--) {
        const who = r.pick([owner, reviewer, 'admin', 'owner'] as UserKey[]);
        const when = new Date(cur.decidedAt!.getTime() + r.next() * (now.getTime() - HOUR - cur.decidedAt!.getTime()));
        audit.push({ tenantId, actorId: uid[who], action: r.next() < 0.7 ? 'document.view' : 'document.download', entityType: 'document', entityId: docId,
          details: { ...label(cur.versionNo), fileName: cur.fileName }, createdAt: when });
      }
    }
    for (const a of spec.appoint ?? []) {
      const when = later(t0, 30);
      out.documentGrants.push({ tenantId, documentId: docId, userId: uid[a], createdAt: when });
      audit.push({ tenantId, actorId: uid[owner], action: 'document.access_change', entityType: 'document', entityId: docId, details: { number, title: spec.title, principal: uname[a], level: 'view', change: 'grant' }, createdAt: when });
    }
    for (const f of spec.followers ?? []) out.followers.push({ tenantId, documentId: docId, userId: uid[f], createdAt: later(t0, 48) });
    for (const tag of spec.tags) out.tags.push({ tenantId, documentId: docId, tag });

    const archivedAt = spec.archived ? at(spec.archived) : null;
    const deletedAt = spec.trashed ? at(spec.trashed) : null;
    const deletedBy = deletedAt ? (owner === 'owner' ? uid.owner : uid.admin) : null;
    if (archivedAt) audit.push({ tenantId, actorId: uid[owner], action: 'document.archive', entityType: 'document', entityId: docId, details: { number, title: spec.title }, createdAt: archivedAt });
    if (deletedAt) audit.push({ tenantId, actorId: deletedBy, action: 'document.trash', entityType: 'document', entityId: docId, details: { number, title: spec.title }, createdAt: deletedAt });
    const updatedAt = new Date(Math.max(lastEvent.getTime(), archivedAt?.getTime() ?? 0, deletedAt?.getTime() ?? 0));
    out.documents.push({
      id: docId, tenantId, number, title: spec.title, description: spec.description ?? null, categoryId: catId[spec.cat]!, folderId: folder.id, ownerId: uid[owner],
      departmentId: folder.dept ? deptId[folder.dept] : null, confidentiality: conf, effectiveDate, expiryDate, currentVersionId: null, latestVersionNo: plan.length,
      archivedAt, deletedAt, deletedBy, createdBy: uid[owner], createdAt: t0, updatedAt,
    });
    if (currentVersionId) out.current.push({ documentId: docId, versionId: currentVersionId });
  }

  audit.sort((a, b) => a.createdAt!.getTime() - b.createdAt!.getTime());
  return {
    tenant: { id: tenantId, name: DEMO_TENANT_NAME, createdAt: created },
    users,
    departments: DEPARTMENTS.map((d) => ({ id: deptId[d.key], tenantId, name: d.name, createdAt: created })),
    categories: cats,
    folders: folderRows,
    folderGrants: folderGrantRows,
    counters,
    audit,
    ...out,
  };
}
