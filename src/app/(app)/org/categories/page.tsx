import { Tags } from 'lucide-react';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/display';
import { Restricted } from '@/components/ui/restricted';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { getT, pageTitle } from '@/i18n/server';
import { requireTenantContext } from '@/modules/auth/context';
import { CategoryRowActions, NewCategoryButton } from '@/modules/org/components';
import { categoryLabel } from '@/modules/org/defaults';
import { orgRepo } from '@/modules/org/repository';
import { isAdmin } from '@/modules/shared/policy';

export const generateMetadata = pageTitle('Kategori dokumen');

/** DMS-FR-006: document categories; the code prefixes document numbers. */
export default async function CategoriesPage() {
  const ctx = await requireTenantContext();
  const t = await getT();
  if (!isAdmin(ctx)) return <Restricted title={t('Kategori dokumen')} heading={t('Akses terbatas')} description={t('Halaman ini hanya untuk Admin dan Pemilik.')} />;
  const rows = await orgRepo().categories(ctx);
  const newButton = <NewCategoryButton />;
  return (
    <>
      <PageHeader title={t('Kategori dokumen')} description={t('Kode kategori menjadi awalan nomor dokumen, misalnya SOP-2026-0007.')} actions={newButton} />
      <Card>
        {rows.length === 0 ? <EmptyState icon={Tags} title={t('Belum ada kategori')} description={t('Buat kategori sebelum mengunggah dokumen.')} action={newButton} /> : (
          <Table>
            <THead><tr><TH>{t('Kode')}</TH><TH>{t('Kategori')}</TH><TH className="hidden sm:table-cell">{t('Status')}</TH><TH className="text-right">{t('Dokumen')}</TH>
              <TH className="w-24"><span className="sr-only">{t('Aksi')}</span></TH></tr></THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.id}>
                  <TD className="font-mono text-xs">{r.code}</TD>
                  <TD className="font-medium">{categoryLabel(t, r.name)}</TD>
                  <TD className="hidden sm:table-cell">{r.isActive ? <Badge tone="success">{t('Aktif')}</Badge> : <Badge>{t('Nonaktif')}</Badge>}</TD>
                  <TD className="tabular text-right">{t.num(r.documentCount)}</TD>
                  <TD><CategoryRowActions id={r.id} initial={{ code: r.code, name: r.name, isActive: r.isActive }} /></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
