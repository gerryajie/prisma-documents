import { Trash2 } from 'lucide-react';
import { Card, EmptyState, PageHeader } from '@/components/ui/display';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { getT, pageTitle } from '@/i18n/server';
import { requireTenantContext } from '@/modules/auth/context';
import { PurgeButton, RestoreFromTrashButton } from '@/modules/lifecycle/components';
import { lifecycleRepo } from '@/modules/lifecycle/repository';
import { categoryLabel } from '@/modules/org/defaults';

export const generateMetadata = pageTitle('Tempat sampah');

/**
 * DMS-FR-016: deleted documents, restorable for 30 days by their owner, an admin or the owner; owner/admin may delete
 * them permanently. Opening the page as owner/admin also empties what is older than 30 days (no scheduler).
 */
export default async function TrashPage() {
  const ctx = await requireTenantContext();
  const repo = lifecycleRepo();
  await repo.housekeeping(ctx);
  const [t, rows] = await Promise.all([getT(), repo.trashList(ctx)]);
  const dateTime = new Intl.DateTimeFormat(t.intl, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
  const date = new Intl.DateTimeFormat(t.intl, { dateStyle: 'medium', timeZone: 'Asia/Jakarta' });
  const all = ctx.role === 'owner' || ctx.role === 'admin';

  return (
    <>
      <PageHeader title={t('Tempat sampah')} description={all
        ? t('Dokumen yang dihapus di organisasi ini. Dapat dipulihkan selama 30 hari, setelah itu dihapus permanen.')
        : t('Dokumen milik Anda yang dihapus. Dapat dipulihkan selama 30 hari, setelah itu dihapus permanen.')} />
      <Card>
        {rows.length === 0
          ? <EmptyState icon={Trash2} title={t('Tempat sampah kosong')} description={t('Dokumen yang dihapus muncul di sini selama 30 hari.')} />
          : <Table>
            <THead><tr>
              <TH>{t('Dokumen')}</TH><TH className="hidden md:table-cell">{t('Pemilik dokumen')}</TH><TH className="hidden md:table-cell">{t('Dihapus')}</TH>
              <TH>{t('Dihapus permanen')}</TH><TH><span className="sr-only">{t('Aksi')}</span></TH>
            </tr></THead>
            <TBody>{rows.map((r) => { const label = `${r.number} · ${r.title}`; return (
              <TR key={r.id} data-testid="trash-row">
                <TD><p className="font-medium"><span className="tabular text-muted">{r.number}</span> · {r.title}</p><p className="text-xs text-muted">{categoryLabel(t, r.categoryName)}</p></TD>
                <TD className="hidden md:table-cell">{r.ownerName}</TD>
                <TD className="hidden whitespace-nowrap text-muted md:table-cell">{dateTime.format(r.deletedAt)}{r.deletedByName ? <><br /><span className="text-xs">{r.deletedByName}</span></> : null}</TD>
                <TD className="whitespace-nowrap text-muted">{date.format(r.purgeAt)}</TD>
                <TD><div className="flex justify-end gap-1">
                  <RestoreFromTrashButton documentId={r.id} label={label} />
                  {r.canPurge && <PurgeButton documentId={r.id} label={label} />}
                </div></TD>
              </TR>
            ); })}</TBody>
          </Table>}
      </Card>
    </>
  );
}
