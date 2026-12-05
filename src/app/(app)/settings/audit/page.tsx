import Link from 'next/link';
import { History, ShieldAlert } from 'lucide-react';
import { ROLE_LABEL } from '@/components/layout/nav';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/display';
import { Select } from '@/components/ui/form';
import { ListToolbar, Pagination } from '@/components/ui/page-parts';
import { getT, pageTitle } from '@/i18n/server';
import { msg, type Translator } from '@/i18n/translate';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { AUDIT_ENTITIES, AUDIT_ENTITY_LABEL, describeAction, detailsLabel, entityLabel } from '@/modules/audit/labels';
import { auditListParams, auditRepo } from '@/modules/audit/repository';
import { requireTenantContext } from '@/modules/auth/context';
import { METADATA_LABEL } from '@/modules/documents/schema';
import { PAGE_SIZE, canManageUsers, type Role } from '@/modules/shared/policy';

export const generateMetadata = pageTitle('Log audit');

const str = (v: unknown) => (typeof v === 'string' ? v : null);
const SETTING_LABEL: Record<string, string> = { maxFileMb: msg('Ukuran file maksimal (MB)'), storageQuotaMb: msg('Kuota penyimpanan (MB)') };
const GRANT_LABEL: Record<string, string> = { view: msg('Lihat'), contribute: msg('Kontribusi'), manage: msg('Kelola') };

/**
 * Human summary of what changed (DMS-FR-024), built only from the details each action records: version numbers,
 * file names, field names, reasons and access levels. File contents and download links are never in the details.
 */
function change(t: Translator, action: string, d: Record<string, unknown> | null): string | null {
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
    case 'document.compare': return typeof d.from === 'number' && typeof d.version === 'number' ? t('Versi {a} ↔ {b}', { a: d.from, b: d.version }) : null;
    case 'document.reject': return join(version, str(d.reason));
    case 'document.update': return Array.isArray(d.fields) ? d.fields.map((f) => t(METADATA_LABEL[String(f)] ?? String(f))).join(', ') : null;
    case 'folder.access_change': case 'document.access_change': {
      const lv = (v: unknown) => (str(v) ? t(GRANT_LABEL[v as string] ?? (v as string)) : null);
      if (d.change === 'revoke') return join(str(d.principal), `${lv(d.from) ?? ''} → ${t('dicabut')}`.trim());
      return join(str(d.principal), lv(d.from) ? `${lv(d.from)} → ${lv(d.level)}` : lv(d.level));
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

/** DMS-FR-024: audit log (owner/admin only). */
export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireTenantContext();
  const t = await getT();
  const dateTime = new Intl.DateTimeFormat(t.intl, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
  if (!canManageUsers(ctx)) {
    return (
      <>
        <PageHeader title={t('Log audit')} />
        <Card><EmptyState icon={ShieldAlert} title={t('Akses terbatas')} description={t('Log audit hanya dapat dibuka oleh Pemilik dan Admin.')} /></Card>
      </>
    );
  }
  const params = auditListParams.parse(await searchParams);
  const { rows, total, document } = await auditRepo().list(ctx, params);
  const filtered = Boolean(params.entity || params.document);

  return (
    <>
      <PageHeader title={t('Log audit')} description={document
        ? t('Riwayat audit {name}: unggahan, versi, tinjauan, akses, pratinjau, dan unduhan.', { name: `${document.number} · ${document.title}` })
        : t('Riwayat unggahan, persetujuan, akses, unduhan, dan penghapusan di organisasi Anda.')} />
      <Card>
        <ListToolbar basePath="/settings/audit" placeholder="" filtered={filtered} hideSearch>
          <Select name="entity" defaultValue={params.entity ?? ''} aria-label={t('Jenis data')} className="sm:w-48">
            <option value="">{t('Semua jenis data')}</option>{AUDIT_ENTITIES.map((e) => <option key={e} value={e}>{t(AUDIT_ENTITY_LABEL[e])}</option>)}
          </Select>
          {params.document && <input type="hidden" name="document" value={params.document} />}
        </ListToolbar>
        {rows.length === 0 ? <EmptyState icon={History} title={t('Belum ada catatan')} description={t('Aktivitas perubahan data akan tercatat di sini.')} /> : (
          <>
            <Table>
              <THead><tr><TH>{t('Waktu')}</TH><TH>{t('kolom|Pengguna')}</TH><TH>{t('Tindakan')}</TH><TH>{t('Data')}</TH><TH>{t('Perubahan')}</TH></tr></THead>
              <TBody>
                {rows.map((r) => {
                  const { verb, tone } = describeAction(r.action);
                  const label = r.liveLabel ?? detailsLabel(r.details);
                  return (
                    <TR key={r.id}>
                      <TD className="whitespace-nowrap text-muted">{dateTime.format(r.createdAt)}</TD>
                      <TD className="whitespace-nowrap">{r.actorName ?? <span className="text-muted">{t('Sistem')}</span>}</TD>
                      <TD className="whitespace-nowrap"><Badge tone={tone}>{t(verb)}</Badge> <span className="text-muted">{r.action === 'user.password_change' ? '' : t(entityLabel(r.entityType))}</span></TD>
                      <TD className="max-w-64 truncate">
                        {label && r.href && !r.action.endsWith('.delete')
                          ? <Link href={r.href} className="text-primary hover:underline">{label}</Link>
                          : label ? <span className={r.action.endsWith('.delete') ? 'text-muted line-through' : ''}>{label}</span> : <span className="text-muted">—</span>}
                      </TD>
                      <TD className="max-w-96 text-muted">{change(t, r.action, r.details) ?? '—'}</TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
            <Pagination page={params.page} pageSize={PAGE_SIZE} total={total} basePath="/settings/audit" params={{ entity: params.entity, document: params.document }} />
          </>
        )}
      </Card>
    </>
  );
}
