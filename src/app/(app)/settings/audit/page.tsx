import Link from 'next/link';
import { History, ShieldAlert } from 'lucide-react';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/display';
import { Input, Select } from '@/components/ui/form';
import { ListToolbar, Pagination } from '@/components/ui/page-parts';
import { getT, pageTitle } from '@/i18n/server';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { describeChange, isRemoval } from '@/modules/audit/describe';
import { AUDIT_ENTITIES, AUDIT_ENTITY_LABEL, AUDIT_GROUPS, AUDIT_GROUP_LABEL, describeAction, detailsLabel, entityLabel } from '@/modules/audit/labels';
import { auditListParams, auditRepo } from '@/modules/audit/repository';
import { requireTenantContext } from '@/modules/auth/context';
import { PAGE_SIZE, canManageUsers } from '@/modules/shared/policy';

export const generateMetadata = pageTitle('Log audit');

/** DMS-FR-024: audit log (owner/admin only), organisation-wide or for one document (`?document=`), with filters. */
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
  const repo = auditRepo();
  const [{ rows, total, document }, actors] = await Promise.all([repo.list(ctx, params), repo.actorOptions(ctx)]);
  const filtered = Boolean(params.entity || params.document || params.group || params.actor || params.from || params.to);
  const kept = { entity: params.entity, document: params.document, group: params.group, actor: params.actor, from: params.from, to: params.to };

  return (
    <>
      <PageHeader title={t('Log audit')} description={document
        ? t('Riwayat audit {name}: unggahan, versi, tinjauan, akses, pratinjau, dan unduhan.', { name: `${document.number} · ${document.title}` })
        : t('Riwayat unggahan, persetujuan, akses, unduhan, dan penghapusan di organisasi Anda.')} />
      <Card>
        <ListToolbar basePath="/settings/audit" placeholder="" filtered={filtered} hideSearch>
          {!params.document && <Select name="entity" defaultValue={params.entity ?? ''} aria-label={t('Jenis data')} className="sm:w-44">
            <option value="">{t('Semua jenis data')}</option>{AUDIT_ENTITIES.map((e) => <option key={e} value={e}>{t(AUDIT_ENTITY_LABEL[e])}</option>)}
          </Select>}
          <Select name="group" defaultValue={params.group ?? ''} aria-label={t('Jenis aktivitas')} className="sm:w-52">
            <option value="">{t('Semua aktivitas')}</option>{AUDIT_GROUPS.map((g) => <option key={g} value={g}>{t(AUDIT_GROUP_LABEL[g])}</option>)}
          </Select>
          <Select name="actor" defaultValue={params.actor ?? ''} aria-label={t('kolom|Pengguna')} className="sm:w-44">
            <option value="">{t('Semua pengguna')}</option>{actors.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
          <div className="flex items-center gap-2">
            <Input type="date" name="from" defaultValue={params.from ?? ''} aria-label={t('Dari tanggal')} className="sm:w-40" />
            <span className="text-muted" aria-hidden="true">–</span>
            <Input type="date" name="to" defaultValue={params.to ?? ''} aria-label={t('Sampai tanggal')} className="sm:w-40" />
          </div>
          {params.document && <input type="hidden" name="document" value={params.document} />}
        </ListToolbar>
        {rows.length === 0 ? <EmptyState icon={History} title={t('Belum ada catatan')} description={filtered ? t('Tidak ada catatan yang cocok dengan filter ini.') : t('Aktivitas perubahan data akan tercatat di sini.')} /> : (
          <>
            <Table>
              <THead><tr><TH>{t('Waktu')}</TH><TH>{t('kolom|Pengguna')}</TH><TH>{t('Tindakan')}</TH><TH>{t('Data')}</TH><TH>{t('Perubahan')}</TH></tr></THead>
              <TBody>
                {rows.map((r) => {
                  const { verb, tone } = describeAction(r.action);
                  const label = r.liveLabel ?? detailsLabel(r.details);
                  const gone = isRemoval(r.action);
                  return (
                    <TR key={r.id} data-testid="audit-row">
                      <TD className="whitespace-nowrap text-muted">{dateTime.format(r.createdAt)}</TD>
                      <TD className="whitespace-nowrap">{r.actorName ?? <span className="text-muted">{t('Sistem')}</span>}</TD>
                      <TD className="whitespace-nowrap"><Badge tone={tone}>{t(verb)}</Badge> <span className="text-muted">{r.action === 'user.password_change' ? '' : t(entityLabel(r.entityType))}</span></TD>
                      <TD className="max-w-64 truncate">
                        {label && r.href && !gone
                          ? <Link href={r.href} className="text-primary hover:underline">{label}</Link>
                          : label ? <span className={gone ? 'text-muted line-through' : ''}>{label}</span> : <span className="text-muted">—</span>}
                      </TD>
                      <TD className="max-w-96 text-muted">{describeChange(t, r.action, r.details) ?? '—'}</TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
            <Pagination page={params.page} pageSize={PAGE_SIZE} total={total} basePath="/settings/audit" params={kept} />
          </>
        )}
      </Card>
    </>
  );
}
