/**
 * Documents rows of the PCN demo world (scripts/pcn/shared.ts): the 50 documents of "PT Prisma Centra Nusantara" —
 * customer contracts of won Prisma CRM deals, signed POs of Prisma Procurement, employee contracts of Prisma HR, SOPs,
 * policies, permits and templates — with the same ids and numbers the other apps link to. Departments mirror Prisma HR
 * (`hr-department:<id>`). Generated PDF files, versions through the review workflow, tags, followers, notifications and
 * an audit trail. Adapted from `scripts/demo-data.ts`. No database or storage access here.
 */
import { createHash, randomUUID } from 'node:crypto';
import type { VersionMetadata } from '../src/db/schema';
import { todayWib } from '../src/lib/dates';
import { MIME } from '../src/modules/files/sniff';
import { DEFAULT_CATEGORIES } from '../src/modules/org/defaults';
import type { DemoData } from './demo-data';
import { sampleDocx, samplePdf } from './sample-files';
import { buildWorld, DEPARTMENTS, departmentIdOf, emailOf, PCN_TENANT_NAME, pcnId, person, prng, TIME, usersOf, userIdOf, type DeptKey, type DmsDoc } from './pcn/shared';

const { DAY, HOUR } = TIME;
type Level = 'view' | 'contribute' | 'manage';
type VStatus = 'draft' | 'in_review' | 'approved' | 'rejected' | 'superseded';
const ALL: DeptKey[] = ['dir', 'sdm', 'keu', 'jual', 'prj', 'pgd', 'gdg'];
const viewAll = (except: DeptKey) => ALL.filter((d) => d !== except).map((dept) => ({ dept, level: 'view' as Level }));
const FOLDERS: { key: string; name: string; parent?: string; dept?: DeptKey; grants?: { dept: DeptKey; level: Level }[] }[] = [
  { key: 'kbj', name: 'Kebijakan & SOP Perusahaan', dept: 'dir', grants: viewAll('dir') },
  { key: 'sop', name: 'SOP Operasional', parent: 'kbj', grants: [{ dept: 'prj', level: 'contribute' }, { dept: 'gdg', level: 'contribute' }, { dept: 'pgd', level: 'contribute' }] },
  { key: 'tpl', name: 'Template & Formulir', parent: 'kbj' },
  { key: 'lgl', name: 'Legal & Perizinan', dept: 'dir', grants: [{ dept: 'keu', level: 'view' }, { dept: 'jual', level: 'view' }] },
  { key: 'jual', name: 'Penjualan', dept: 'jual', grants: [{ dept: 'prj', level: 'view' }, { dept: 'keu', level: 'view' }] },
  { key: 'ktr', name: 'Kontrak Pelanggan', parent: 'jual' },
  { key: 'pgd', name: 'Pengadaan & Vendor', dept: 'pgd', grants: [{ dept: 'keu', level: 'view' }, { dept: 'gdg', level: 'view' }] },
  { key: 'po', name: 'PO Bertanda Tangan', parent: 'pgd' },
  { key: 'sdm', name: 'SDM & Umum', dept: 'sdm' },
  { key: 'pkwt', name: 'Kontrak Karyawan', parent: 'sdm' },
  { key: 'prj', name: 'Proyek & Instalasi', dept: 'prj', grants: [{ dept: 'jual', level: 'view' }, { dept: 'gdg', level: 'view' }] },
];
/** The Documents user who owns a document: its author if they have a login, otherwise the head of the department. */
const HEAD: Record<DeptKey, string> = { dir: 'ratna', sdm: 'sari', keu: 'yuliana', jual: 'bambang', prj: 'hendra', pgd: 'yudi', gdg: 'lestari' };
const slug = (title: string) => title.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80);
const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

export function buildPcnDocumentsData(now: Date, passwordHash: string, ownerLogin?: { email: string; name: string }): DemoData {
  const w = buildWorld(now);
  now = new Date(w.now);
  const r = prng(81);
  const tenantId = pcnId('tenant:documents');
  const today = todayWib(now);
  const created = new Date(w.t0 - 60 * DAY);
  const later = (d: Date, hours: number) => new Date(Math.min(now.getTime() - HOUR / 2, d.getTime() + hours * HOUR));
  const team = usersOf('documents');
  const has = (key: string) => team.some((p) => p.key === key);
  const uid = (key: string) => userIdOf(key);
  const uname = (key: string) => (key === 'owner' && ownerLogin ? ownerLogin.name : person(key).name);
  const deptRef = (d: DeptKey) => departmentIdOf(d);
  const deptId = (d: DeptKey) => pcnId(`documents-department:${d}`);
  const users: DemoData['users'] = team.map((p) => ({
    id: uid(p.key), tenantId, email: p.key === 'owner' && ownerLogin ? ownerLogin.email : emailOf(p), name: uname(p.key),
    passwordHash, role: p.apps.documents as 'owner' | 'admin' | 'manager' | 'staff', departmentId: p.key === 'owner' ? null : deptId(p.dept), isActive: true, mustChangePassword: false,
    lastLoginAt: new Date(now.getTime() - r.int(1, 72) * HOUR), createdAt: created,
  }));
  /** Who decides a version uploaded by whom (never the uploader). */
  const reviewerOf = (owner: string) => (owner === 'ratna' ? 'owner' : ['owner', 'sari', 'bambang', 'hendra', 'yudi', 'lestari', 'yuliana'].includes(owner) ? 'ratna' : HEAD[person(owner).dept] === owner ? 'ratna' : HEAD[person(owner).dept]);
  const cats = DEFAULT_CATEGORIES.map((c) => ({ id: pcnId(`dms-category:${c.code}`), tenantId, code: c.code as string, name: c.name as string, createdAt: created }));
  const catId = Object.fromEntries(cats.map((c) => [c.code, c.id])) as Record<string, string>;
  const audit: DemoData['audit'] = [{ tenantId, actorId: uid('owner'), action: 'tenant.create', entityType: 'tenant', entityId: tenantId, details: { name: PCN_TENANT_NAME }, createdAt: created }];

  const folderRows: DemoData['folders'] = []; const folderGrantRows: DemoData['folderGrants'] = [];
  const folderByKey = new Map<string, { id: string; dept: DeptKey | null; depth: number }>();
  FOLDERS.forEach((f, i) => {
    const parent = f.parent ? folderByKey.get(f.parent)! : null;
    const id = pcnId(`folder:${f.key}`), at0 = new Date(created.getTime() + (i + 1) * HOUR);
    const dept = f.dept ?? parent?.dept ?? null;
    folderByKey.set(f.key, { id, dept, depth: parent ? parent.depth + 1 : 1 });
    folderRows.push({ id, tenantId, parentId: parent?.id ?? null, name: f.name, departmentId: f.dept ? deptId(f.dept) : null, depth: parent ? parent.depth + 1 : 1, createdBy: uid('owner'), createdAt: at0, updatedAt: at0 });
    audit.push({ tenantId, actorId: uid('owner'), action: 'folder.create', entityType: 'folder', entityId: id, details: { name: f.name, parent: parent ? FOLDERS.find((x) => x.key === f.parent)!.name : null }, createdAt: at0 });
    for (const g of f.grants ?? []) {
      folderGrantRows.push({ tenantId, folderId: id, departmentId: deptId(g.dept), userId: null, level: g.level, createdAt: at0 });
      audit.push({ tenantId, actorId: uid('owner'), action: 'folder.access_change', entityType: 'folder', entityId: id, details: { name: f.name, principal: DEPARTMENTS.find((d) => d.key === g.dept)!.name, level: g.level, from: null }, createdAt: new Date(at0.getTime() + 60_000) });
    }
  });
  const folderOf = (d: DmsDoc) => (d.link?.app === 'crm' ? 'ktr' : d.link?.app === 'procurement' ? 'po' : d.link?.app === 'hr' ? 'pkwt' : d.category === 'SOP' || d.category === 'KBJ' ? (d.category === 'SOP' ? 'sop' : 'kbj') : d.category === 'LGL' ? 'lgl' : d.category === 'TPL' ? 'tpl' : 'prj');

  const counterMap = new Map<string, number>();
  const out: Pick<DemoData, 'documents' | 'versions' | 'current' | 'texts' | 'tags' | 'documentGrants' | 'followers' | 'notifications' | 'files'> = {
    documents: [], versions: [], current: [], texts: [], tags: [], documentGrants: [], followers: [], notifications: [], files: [],
  };
  for (const d of w.documents) {
    const year = Number(d.number.split('-')[1]); const ck = `${d.category}:${year}`; counterMap.set(ck, Math.max(counterMap.get(ck) ?? 0, Number(d.number.slice(-4))));
    const owner = has(d.owner) ? d.owner : HEAD[d.dept];
    const reviewer = reviewerOf(owner);
    const folder = folderByKey.get(folderOf(d))!;
    const t0 = new Date(d.createdAt);
    const conf: 'internal' | 'restricted' | 'confidential' = d.link?.app === 'hr' ? 'confidential' : d.category === 'KTR' || d.category === 'KEU' ? 'restricted' : 'internal';
    const plan: VStatus[] = d.status === 'draft' ? ['draft'] : d.status === 'in_review' ? (d.versions > 1 ? ['approved', 'in_review'] : ['in_review'])
      : d.versions === 3 ? ['superseded', 'superseded', 'approved'] : d.versions === 2 ? ['superseded', 'approved'] : ['approved'];
    const label = (v: number) => ({ number: d.number, title: d.title, version: v });
    let effectiveDate: string | null = null, currentVersionId: string | null = null, lastEvent = t0;
    const ageDays = Math.max(1, Math.round((now.getTime() - t0.getTime()) / DAY));
    const meta = (): VersionMetadata => ({ title: d.title, description: d.summary, confidentiality: conf, effectiveDate, expiryDate: d.expiresAt, tags: [...d.tags].sort() });
    plan.forEach((status, i) => {
      const no = i + 1, open = status === 'draft' || status === 'in_review';
      const vAt = i === 0 ? t0 : new Date(Math.min(now.getTime() - HOUR, now.getTime() - (open ? r.int(1, Math.max(1, Math.min(6, ageDays - 1))) : Math.max(1, Math.round(ageDays - (i * ageDays) / plan.length))) * DAY));
      const paragraphs = [d.summary, `Nomor dokumen ${d.number}, ${PCN_TENANT_NAME}.`, ...(no > 1 ? [`Revisi ${no}: penyesuaian ruang lingkup dan lampiran teknis.`] : [])];
      const format = d.category === 'TPL' ? 'docx' : 'pdf';
      const body = format === 'docx' ? sampleDocx(d.title, paragraphs) : samplePdf(d.title, paragraphs);
      const fileName = `${slug(d.title)}${no > 1 ? `_v${no}` : ''}.${format}`;
      // Storage keys are random: a new seed never collides with objects of an earlier one (they are removed afterwards).
      const key = `${tenantId}/${uid(owner)}/${randomUUID()}/${fileName}`;
      out.files.push({ key, body, contentType: MIME[format] });
      const submitted = status === 'draft' ? null : later(vAt, r.int(1, 20));
      const decided = status === 'approved' || status === 'superseded' || status === 'rejected' ? later(submitted!, r.int(4, 30)) : null;
      if (status === 'approved' || status === 'superseded') effectiveDate ??= todayWib(decided!);
      const id = pcnId(`dms-version:${d.id}:${no}`);
      out.versions.push({
        id, tenantId, documentId: d.id, versionNo: no, storageKey: key, fileName, mimeType: MIME[format], sizeBytes: body.length, sha256: sha256(body),
        changeNote: i === 0 ? (open ? null : 'Versi awal') : 'Revisi ruang lingkup', status, uploadedBy: uid(owner), submittedAt: submitted, submittedBy: submitted ? uid(owner) : null,
        reviewerId: submitted ? uid(reviewer) : null, decidedBy: decided ? uid(reviewer) : null, decidedAt: decided, decisionNote: null, metadata: meta(), restoredFrom: null, createdAt: vAt,
      });
      out.texts.push({ tenantId, versionId: id, content: [d.title, ...paragraphs].join('\n\n'), truncated: false });
      if (status === 'approved') currentVersionId = id;
      audit.push({ tenantId, actorId: uid(owner), action: i === 0 ? 'document.upload' : 'document.version_upload', entityType: 'document', entityId: d.id, details: { ...label(no), fileName }, createdAt: vAt });
      if (submitted) audit.push({ tenantId, actorId: uid(owner), action: 'document.submit', entityType: 'document', entityId: d.id, details: { ...label(no), reviewer: uname(reviewer) }, createdAt: submitted });
      if (decided) audit.push({ tenantId, actorId: uid(reviewer), action: 'document.approve', entityType: 'document', entityId: d.id, details: { ...label(no), fileName, reason: null }, createdAt: decided });
      lastEvent = decided ?? submitted ?? vAt;
      if (status === 'in_review') out.notifications.push({ tenantId, userId: uid(reviewer), kind: 'review_requested', actorId: uid(owner), entityType: 'document', entityId: d.id, details: label(no), createdAt: submitted! });
      if (status === 'approved' && now.getTime() - decided!.getTime() < 45 * DAY) {
        out.notifications.push({ tenantId, userId: uid(owner), kind: 'version_approved', actorId: uid(reviewer), entityType: 'document', entityId: d.id, details: label(no), readAt: now.getTime() - decided!.getTime() > 7 * DAY ? later(decided!, 6) : null, createdAt: decided! });
      }
    });
    if (currentVersionId) {
      const cur = out.versions.find((v) => v.id === currentVersionId)!;
      for (let k = r.int(1, 3); k > 0; k--) {
        const who = r.pick([owner, reviewer, 'owner']);
        audit.push({ tenantId, actorId: uid(who), action: r.next() < 0.7 ? 'document.view' : 'document.download', entityType: 'document', entityId: d.id,
          details: { ...label(cur.versionNo), fileName: cur.fileName }, createdAt: new Date(cur.decidedAt!.getTime() + r.next() * (now.getTime() - HOUR - cur.decidedAt!.getTime())) });
      }
    }
    // The project manager follows customer contracts; the warehouse head follows SOPs of the warehouse.
    const followers = d.link?.app === 'crm' ? ['hendra'] : d.category === 'SOP' && d.dept === 'gdg' ? ['ratna'] : [];
    for (const f of followers.filter((x) => x !== owner)) out.followers.push({ tenantId, documentId: d.id, userId: uid(f), createdAt: later(t0, 48) });
    for (const tag of d.tags) out.tags.push({ tenantId, documentId: d.id, tag });
    out.documents.push({
      id: d.id, tenantId, number: d.number, title: d.title, description: d.summary, categoryId: catId[d.category]!, folderId: folder.id, ownerId: uid(owner),
      departmentId: folder.dept ? deptId(folder.dept) : null, confidentiality: conf, effectiveDate, expiryDate: d.expiresAt, currentVersionId: null, latestVersionNo: plan.length,
      archivedAt: null, deletedAt: null, deletedBy: null, createdBy: uid(owner), createdAt: t0, updatedAt: lastEvent,
    });
    if (currentVersionId) out.current.push({ documentId: d.id, versionId: currentVersionId });
  }
  audit.sort((a, b) => a.createdAt!.getTime() - b.createdAt!.getTime());
  return {
    tenant: { id: tenantId, name: PCN_TENANT_NAME, createdAt: created },
    users,
    departments: DEPARTMENTS.map((d) => ({ id: deptId(d.key), tenantId, name: d.name, sourceKey: `hr-department:${deptRef(d.key)}`, createdAt: created })),
    categories: cats, folders: folderRows, folderGrants: folderGrantRows,
    counters: [...counterMap].map(([k, value]) => { const [code, year] = k.split(':'); return { tenantId, categoryId: catId[code!]!, year: Number(year), value }; }),
    audit, ...out,
  };
}
