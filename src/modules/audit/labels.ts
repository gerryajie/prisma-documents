import { msg } from '@/i18n/translate';
/** Shared labels for the audit log (DMS-FR-024). */
export const AUDIT_ENTITIES = ['document', 'folder', 'org', 'tenant', 'user'] as const;
export type AuditEntity = (typeof AUDIT_ENTITIES)[number];

export const AUDIT_ENTITY_LABEL: Record<AuditEntity, string> = {
  document: msg('Dokumen'), folder: msg('Folder'), org: msg('Struktur organisasi'), tenant: msg('Pengaturan'), user: msg('Pengguna'),
};

/** DMS-FR-024 filter by kind of activity; each group is a list of action patterns (SQL LIKE). */
export const AUDIT_GROUPS = ['upload', 'review', 'metadata', 'access', 'read', 'ai', 'lifecycle', 'settings'] as const;
export type AuditGroup = (typeof AUDIT_GROUPS)[number];
export const AUDIT_GROUP_LABEL: Record<AuditGroup, string> = {
  upload: msg('Unggahan dan versi'), review: msg('Tinjauan dan keputusan'), metadata: msg('Metadata dan folder'), access: msg('Akses dan peran'),
  read: msg('Pratinjau dan unduhan'), ai: msg('Penggunaan AI'), lifecycle: msg('Arsip dan penghapusan'), settings: msg('Pengaturan dan pengguna'),
};
export const AUDIT_GROUP_ACTIONS: Record<AuditGroup, string[]> = {
  upload: ['document.upload', 'document.version_upload', 'document.version_restore', 'document.draft_delete'],
  review: ['document.submit', 'document.withdraw', 'document.reviewer_change', 'document.approve', 'document.reject'],
  metadata: ['document.update', 'folder.create', 'folder.rename', 'folder.move'],
  access: ['folder.access_change', 'document.access_change', 'folder.department_change', 'user.role_change', 'user.department_change'],
  read: ['document.view', 'document.download', 'document.compare'],
  ai: ['document.ai_%'],
  lifecycle: ['document.archive', 'document.unarchive', 'document.trash', 'document.restore', 'document.purge', 'folder.delete'],
  settings: ['tenant.%', 'department.%', 'category.%', 'user.create', 'user.deactivate', 'user.reactivate', 'user.password_%'],
};

const NOUN: Record<string, string> = {
  document: msg('dokumen'), folder: msg('folder'), org: msg('struktur organisasi'), user: msg('pengguna'), tenant: msg('organisasi'),
};
/** Lower-case noun (translation source) for any entity type in the log, including non-filterable ones (tenant at registration). */
export function entityLabel(type: string): string {
  return NOUN[type] ?? type;
}

const VERB: Record<string, string> = {
  create: msg('membuat'), update: msg('mengubah'), delete: msg('menghapus'), submit: msg('mengajukan'), approve: msg('menyetujui'), reject: msg('menolak'),
  settings_change: msg('mengubah pengaturan'), password_change: msg('mengganti password'), password_reset: msg('mereset password'), role_change: msg('mengubah peran'),
  deactivate: msg('menonaktifkan'), reactivate: msg('mengaktifkan kembali'), department_change: msg('mengubah departemen'),
  upload: msg('mengunggah'), version_upload: msg('mengunggah versi'), version_restore: msg('memulihkan versi'), compare: msg('membandingkan versi'), view: msg('melihat'), download: msg('mengunduh'),
  move: msg('memindahkan'), rename: msg('mengganti nama'), access_change: msg('mengubah akses'), archive: msg('mengarsipkan'), unarchive: msg('membuka arsip'),
  trash: msg('memindahkan ke sampah'), restore: msg('memulihkan'), purge: msg('menghapus permanen'), draft_delete: msg('menghapus draf'),
  withdraw: msg('menarik kembali pengajuan'), reviewer_change: msg('mengganti peninjau'),
  ai_summary: msg('meringkas dengan AI'), ai_question: msg('bertanya ke AI tentang'), ai_changes: msg('meringkas perubahan dengan AI'),
};

export type AuditTone = 'success' | 'brand' | 'danger' | 'cyan' | 'warning';
const TONE: Record<string, AuditTone> = {
  create: 'success', update: 'brand', delete: 'danger', submit: 'cyan', approve: 'success', reject: 'warning', settings_change: 'warning',
  role_change: 'warning', deactivate: 'danger', reactivate: 'success', password_reset: 'warning', password_change: 'brand', department_change: 'brand',
  upload: 'success', version_upload: 'success', version_restore: 'warning', compare: 'cyan', view: 'cyan', download: 'cyan', move: 'brand', rename: 'brand',
  access_change: 'warning', archive: 'warning', unarchive: 'success', trash: 'danger', restore: 'success', purge: 'danger', draft_delete: 'danger',
  withdraw: 'warning', reviewer_change: 'brand', ai_summary: 'cyan', ai_question: 'cyan', ai_changes: 'cyan',
};

/** 'document.archive' -> { verb: 'mengarsipkan', tone: 'warning' }. Unknown actions fall back to the raw code. */
export function describeAction(action: string): { verb: string; tone: AuditTone } {
  const op = action.split('.')[1] ?? action;
  return { verb: VERB[op] ?? action, tone: TONE[op] ?? 'brand' };
}

/** Label of a deleted record, taken from the details captured at delete time. */
export function detailsLabel(details: Record<string, unknown> | null): string | null {
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
  // "SOP-2026-0001 · Title" for documents, "BA · Berita acara" for categories, otherwise the name.
  const key = str(details?.number) ?? str(details?.code), name = str(details?.title) ?? str(details?.name);
  return key && name ? `${key} · ${name}` : key ?? name;
}
