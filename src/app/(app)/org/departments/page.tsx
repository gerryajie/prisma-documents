import { Network } from 'lucide-react';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/display';
import { Restricted } from '@/components/ui/restricted';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { getT, pageTitle } from '@/i18n/server';
import { requireTenantContext } from '@/modules/auth/context';
import { DepartmentRowActions, NewDepartmentButton } from '@/modules/org/components';
import { orgRepo } from '@/modules/org/repository';
import { isAdmin } from '@/modules/shared/policy';

export const generateMetadata = pageTitle('Departemen');

/** DMS-FR-004: departments are the unit of folder access (owner and admin). */
export default async function DepartmentsPage() {
  const ctx = await requireTenantContext();
  const t = await getT();
  if (!isAdmin(ctx)) return <Restricted title={t('Departemen')} heading={t('Akses terbatas')} description={t('Halaman ini hanya untuk Admin dan Pemilik.')} />;
  const rows = await orgRepo().departments(ctx);
  const newButton = <NewDepartmentButton />;
  return (
    <>
      <PageHeader title={t('Departemen')} description={t('Unit kerja yang menerima hak akses folder. Bila HebatAI HR terhubung, departemennya ikut tersinkron otomatis.')} actions={newButton} />
      <Card>
        {rows.length === 0 ? <EmptyState icon={Network} title={t('Belum ada departemen')} description={t('Buat departemen agar akses folder bisa diberikan per unit kerja.')} action={newButton} /> : (
          <Table>
            <THead><tr><TH>{t('Departemen')}</TH><TH className="text-right">{t('Pengguna aktif')}</TH><TH className="hidden text-right sm:table-cell">{t('Folder')}</TH>
              <TH className="w-24"><span className="sr-only">{t('Aksi')}</span></TH></tr></THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.id}>
                  <TD className="font-medium">{r.name}{r.fromHr && <Badge tone="neutral" className="ml-2 text-[11px]" data-testid="from-hr">{t('Dari HebatAI HR')}</Badge>}</TD>
                  <TD className="tabular text-right">{t.num(r.userCount)}</TD>
                  <TD className="tabular hidden text-right sm:table-cell">{t.num(r.folderCount)}</TD>
                  <TD><DepartmentRowActions id={r.id} initial={{ name: r.name }} /></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
