import { Files, SearchX, Upload } from 'lucide-react';
import Link from 'next/link';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/display';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/form';
import { ListToolbar, Pagination } from '@/components/ui/page-parts';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { getT, pageTitle } from '@/i18n/server';
import { requireTenantContext } from '@/modules/auth/context';
import { STATUS_TONE, Snippet } from '@/modules/documents/format';
import { documentsRepo } from '@/modules/documents/repository';
import {
  CONFIDENTIALITY, CONFIDENTIALITY_LABEL, DATE_FIELD_LABEL, SEARCH_DATE_FIELDS, SEARCH_SORTS, SORT_LABEL, STATUS_LABEL, documentSearchParams, type DocumentStatus,
} from '@/modules/documents/schema';
import { categoryLabel } from '@/modules/org/defaults';
import { orgRepo } from '@/modules/org/repository';
import { PAGE_SIZE } from '@/modules/shared/policy';

export const generateMetadata = pageTitle('Semua dokumen');

const STATUSES: DocumentStatus[] = ['draft', 'in_review', 'effective', 'rejected'];

/** DMS-FR-014/021: every document the caller may see, with full-text search, filters, sorting and paging. */
export default async function DocumentsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireTenantContext();
  const raw = await searchParams;
  const p = documentSearchParams.parse(raw);
  const repo = documentsRepo();
  const [t, result, options, cats, uploadable] = await Promise.all([getT(), repo.search(ctx, p), repo.searchOptions(ctx), orgRepo().categoryOptions(ctx), repo.uploadFolders(ctx)]);
  const date = new Intl.DateTimeFormat(t.intl, { dateStyle: 'medium', timeZone: 'Asia/Jakarta' });
  const day = (d: string | null) => (d ? date.format(new Date(`${d}T00:00:00+07:00`)) : '—');
  const filters = { q: p.q, category: p.category, folder: p.folder, sub: p.sub, status: p.status, confidentiality: p.confidentiality, owner: p.owner, dateField: p.dateField, from: p.from, to: p.to, sort: p.sort };
  const filtered = Object.values(filters).some(Boolean);
  const sel = 'sm:w-44';

  return (
    <>
      <PageHeader title={t('Semua dokumen')} description={t('Dokumen yang boleh Anda akses. Cari judul, nomor, tag, deskripsi, atau isi dokumen (bahasa Indonesia dan Inggris).')}
        actions={uploadable.length > 0 ? <Button asChild><Link href="/documents/new"><Upload /> {t('Unggah dokumen')}</Link></Button> : undefined} />
      <Card>
        <ListToolbar basePath="/documents" q={p.q} placeholder={t('Cari judul, nomor, tag, atau isi…')} filtered={filtered}>
          <Select name="category" defaultValue={p.category ?? ''} aria-label={t('Kategori')} className={sel}>
            <option value="">{t('Semua kategori')}</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.code} · {categoryLabel(t, c.name)}</option>)}
          </Select>
          <Select name="folder" defaultValue={p.folder ?? ''} aria-label={t('Folder')} className="sm:w-56">
            <option value="">{t('Semua folder')}</option>{options.folders.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </Select>
          <Select name="status" defaultValue={p.status ?? ''} aria-label={t('Status')} className={sel}>
            <option value="">{t('Semua status')}</option>{STATUSES.map((s) => <option key={s} value={s}>{t(STATUS_LABEL[s])}</option>)}
          </Select>
          <Select name="confidentiality" defaultValue={p.confidentiality ?? ''} aria-label={t('Kerahasiaan')} className={sel}>
            <option value="">{t('Semua kerahasiaan')}</option>{CONFIDENTIALITY.map((c) => <option key={c} value={c}>{t(CONFIDENTIALITY_LABEL[c])}</option>)}
          </Select>
          <Select name="owner" defaultValue={p.owner ?? ''} aria-label={t('Pemilik dokumen')} className={sel}>
            <option value="">{t('Semua pemilik')}</option>{options.owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
          <div className="flex flex-wrap items-center gap-2">
            <Select name="dateField" defaultValue={p.dateField ?? 'updated'} aria-label={t('Jenis tanggal')} className={sel}>
              {SEARCH_DATE_FIELDS.map((f) => <option key={f} value={f}>{t(DATE_FIELD_LABEL[f])}</option>)}
            </Select>
            <Input type="date" name="from" defaultValue={p.from ?? ''} aria-label={t('Dari tanggal')} className="w-40" />
            <span className="text-muted" aria-hidden="true">–</span>
            <Input type="date" name="to" defaultValue={p.to ?? ''} aria-label={t('Sampai tanggal')} className="w-40" />
          </div>
          <Select name="sort" defaultValue={p.sort ?? (p.q ? 'relevance' : 'updated')} aria-label={t('Urutkan')} className={sel}>
            {SEARCH_SORTS.map((s) => <option key={s} value={s}>{t(SORT_LABEL[s])}</option>)}
          </Select>
        </ListToolbar>
        {result.rows.length === 0
          ? <EmptyState icon={filtered ? SearchX : Files} title={filtered ? t('Tidak ada dokumen yang cocok') : t('Belum ada dokumen')}
            description={filtered ? t('Coba kata kunci lain atau longgarkan filter.') : t('Dokumen yang Anda unggah atau yang dibagikan kepada Anda akan muncul di sini.')} />
          : <Table>
            <THead><tr><TH>{t('Dokumen')}</TH><TH>{t('Status')}</TH><TH className="hidden md:table-cell">{t('Pemilik dokumen')}</TH><TH className="hidden lg:table-cell">{t('Kedaluwarsa')}</TH><TH className="hidden md:table-cell">{t('Diperbarui')}</TH></tr></THead>
            <TBody>{result.rows.map((d) => (
              <TR key={d.id} data-testid="search-row">
                <TD className="max-w-xl">
                  <Link href={`/documents/${d.id}`} className="font-medium hover:underline"><span className="tabular text-muted">{d.number}</span> · {d.title}</Link>
                  <p className="mt-0.5 text-xs text-muted">{[categoryLabel(t, d.categoryName), d.folderName].filter(Boolean).join(' · ')}
                    {d.confidentiality !== 'internal' && <Badge tone={d.confidentiality === 'confidential' ? 'danger' : 'warning'} className="ml-2">{t(CONFIDENTIALITY_LABEL[d.confidentiality])}</Badge>}</p>
                  {d.snippet && <p className="mt-1 line-clamp-3 text-sm text-muted" data-testid="search-snippet"><Snippet text={d.snippet} /></p>}
                </TD>
                <TD><Badge tone={STATUS_TONE[d.status]}>{t(STATUS_LABEL[d.status])}</Badge></TD>
                <TD className="hidden md:table-cell">{d.ownerName}</TD>
                <TD className="hidden whitespace-nowrap lg:table-cell">{day(d.expiryDate)}</TD>
                <TD className="hidden whitespace-nowrap text-muted md:table-cell">{date.format(d.updatedAt)}</TD>
              </TR>
            ))}</TBody>
          </Table>}
        <Pagination page={p.page} pageSize={PAGE_SIZE} total={result.total} basePath="/documents" params={filters} />
      </Card>
    </>
  );
}
