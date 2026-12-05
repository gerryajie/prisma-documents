import { FileText, Folder, Search, SearchX } from 'lucide-react';
import Link from 'next/link';
import { Badge, Card, CardHeader, CardTitle, EmptyState, PageHeader } from '@/components/ui/display';
import { getT, pageTitle } from '@/i18n/server';
import { requireTenantContext } from '@/modules/auth/context';
import { STATUS_TONE, Snippet } from '@/modules/documents/format';
import { documentsRepo } from '@/modules/documents/repository';
import { STATUS_LABEL } from '@/modules/documents/schema';

export const generateMetadata = pageTitle('Pencarian');

/** DMS-FR-022: header search results, grouped by documents and folders; the full list with filters is /documents. */
export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireTenantContext();
  const q = ((await searchParams).q ?? '').trim().slice(0, 100);
  const t = await getT();
  const header = <PageHeader title={t('Pencarian')} description={q ? t('Hasil untuk "{q}"', { q }) : t('Cari dokumen (judul, nomor, tag, atau isi) dan folder.')} />;
  if (q.length < 2) return <>{header}<Card><EmptyState icon={Search} title={t('Ketik minimal 2 karakter')} description={t('Gunakan kotak pencarian di bagian atas halaman.')} /></Card></>;
  const repo = documentsRepo();
  const [docs, folders] = await Promise.all([repo.search(ctx, { q, page: 1 }, 8), repo.searchFolders(ctx, q)]);
  if (docs.total + folders.total === 0) return <>{header}<Card><EmptyState icon={SearchX} title={t('Tidak ada hasil')} description={t('Coba kata kunci lain atau periksa ejaannya.')} /></Card></>;
  const group = (id: string, title: string, Icon: typeof Search, n: number, more: string | null, children: React.ReactNode) => n === 0 ? null : (
    <Card data-testid={`search-${id}`}>
      <CardHeader className="items-center">
        <CardTitle className="flex items-center gap-2"><Icon className="size-4 text-muted" aria-hidden="true" /> {title} <span className="tabular text-sm font-normal text-muted">{t.num(n)}</span></CardTitle>
        {more && <Link href={more} className="text-sm font-medium text-primary hover:underline">{t('Lihat semua dan saring')}</Link>}
      </CardHeader>
      <ul className="divide-y divide-border">{children}</ul>
    </Card>
  );
  return (
    <>
      {header}
      <div className="space-y-6">
        {group('documents', t('Dokumen'), FileText, docs.total, `/documents?q=${encodeURIComponent(q)}`, docs.rows.map((d) => (
          <li key={d.id}><Link href={`/documents/${d.id}`} className="flex items-start gap-3 px-5 py-3 hover:bg-surface-muted/60">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium"><span className="tabular text-muted">{d.number}</span> · {d.title}</span>
              {d.snippet ? <span className="mt-0.5 line-clamp-2 block text-[13px] text-muted"><Snippet text={d.snippet} /></span> : d.folderName && <span className="block truncate text-[12px] text-muted">{d.folderName}</span>}
            </span>
            <Badge tone={STATUS_TONE[d.status]}>{t(STATUS_LABEL[d.status])}</Badge>
          </Link></li>
        )))}
        {group('folders', t('Folder'), Folder, folders.total, null, folders.rows.map((f) => (
          <li key={f.id}><Link href={`/folders/${f.id}`} className="block px-5 py-2.5 hover:bg-surface-muted/60">
            <span className="block truncate text-sm font-medium">{f.name}</span>
            {f.path && <span className="block truncate text-[12px] text-muted">{f.path}</span>}
          </Link></li>
        )))}
      </div>
    </>
  );
}
