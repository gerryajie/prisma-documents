import { ROLE_LABEL } from '@/components/layout/nav';
import { msg, type Translator } from '@/i18n/translate';
import { METADATA_LABEL } from '@/modules/documents/schema';
import type { Role } from '@/modules/shared/policy';

const str = (v: unknown) => (typeof v === 'string' ? v : null);
const SETTING_LABEL: Record<string, string> = { maxFileMb: msg('Ukuran file maksimal (MB)'), storageQuotaMb: msg('Kuota penyimpanan (MB)') };
const GRANT_LABEL: Record<string, string> = { view: msg('Lihat'), contribute: msg('Kontribusi'), manage: msg('Kelola') };

/** Actions whose record no longer exists afterwards (shown struck through, without a link). */
export const isRemoval = (action: string) => action.endsWith('.delete') || action === 'document.purge';

/**
 * Human summary of what changed (DMS-FR-024), built only from the details each action records: version numbers,
 * file names, field names, reasons and access levels. File contents and download links are never in the details.
 */
export function describeChange(t: Translator, action: string, d: Record<string, unknown> | null): string | null {
  if (!d) return null;
  const join = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' · ') || null;
  const version = typeof d.version === 'number' ? t('Versi {v}', { v: d.version }) : null;
  switch (action) {
    case 'user.create': return join(str(d.role) && `${t('Peran')} ${t(ROLE_LABEL[d.role as Role] ?? (d.role as string))}`, str(d.department));
    case 'user.department_change': return `${str(d.from) ?? t('Tanpa departemen')} → ${str(d.to) ?? t('Tanpa departemen')}`;
    case 'user.role_change': return `${t(ROLE_LABEL[d.from as Role] ?? String(d.from))} → ${t(ROLE_LABEL[d.to as Role] ?? String(d.to))}`;
    case 'document.submit': case 'document.reviewer_change': return join(version, str(d.reviewer) && t('Peninjau: {name}', { name: str(d.reviewer)! }));
    case 'document.withdraw': return version;
    case 'document.upload': case 'document.version_upload': case 'document.view': case 'document.download':
    case 'document.approve': case 'document.draft_delete':
      return join(version, str(d.fileName), str(d.reason));
    case 'document.version_restore': return join(version, typeof d.from === 'number' ? t('dari versi {v}', { v: d.from }) : null, str(d.reason));
    case 'document.ai_summary': case 'document.ai_question': return version;
    case 'document.ai_changes': case 'document.compare': return typeof d.from === 'number' && typeof d.version === 'number' ? t('Versi {a} ↔ {b}', { a: d.from, b: d.version }) : null;
    case 'document.reject': return join(version, str(d.reason));
    case 'document.update': return Array.isArray(d.fields) ? d.fields.map((f) => t(METADATA_LABEL[String(f)] ?? String(f))).join(', ') : null;
    case 'document.purge': return d.auto ? t('Otomatis setelah {n} hari di tempat sampah', { n: Number(d.days) || 30 }) : null;
    case 'folder.access_change': case 'document.access_change': {
      const lv = (v: unknown) => (str(v) ? t(GRANT_LABEL[v as string] ?? (v as string)) : null);
      const who = action === 'document.access_change' && str(d.principal) ? t('{name} (ditunjuk langsung)', { name: str(d.principal)! }) : str(d.principal);
      if (d.change === 'revoke') return join(who, `${lv(d.from) ?? ''} → ${t('dicabut')}`.trim());
      return join(who, lv(d.from) ? `${lv(d.from)} → ${lv(d.level)}` : lv(d.level));
    }
    case 'folder.move': case 'document.move': return `${str(d.from) ?? t('(akar)')} → ${str(d.to) ?? t('(akar)')}`;
    case 'folder.rename': case 'document.rename': return `${str(d.from) ?? ''} → ${str(d.to) ?? ''}`;
    case 'folder.department_change': return `${str(d.from) ?? t('Tanpa departemen')} → ${str(d.to) ?? t('Tanpa departemen')}`;
    case 'folder.create': return str(d.parent) ? t('di {parent}', { parent: str(d.parent)! }) : null;
    case 'tenant.settings_change':
      return Object.entries(d).filter(([k]) => SETTING_LABEL[k]).map(([k, v]) => {
        const c = v as { from: unknown; to: unknown };
        return `${t(SETTING_LABEL[k]!)}: ${t.num(Number(c.from))} → ${t.num(Number(c.to))}`;
      }).join('; ') || null;
  }
  return str(d.reason);
}
