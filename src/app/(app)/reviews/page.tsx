import { ClipboardCheck } from 'lucide-react';
import Link from 'next/link';
import { Badge, Card, CardHeader, CardTitle, EmptyState, PageHeader } from '@/components/ui/display';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { getT, pageTitle } from '@/i18n/server';
import { requireTenantContext } from '@/modules/auth/context';
import { reviewRepo } from '@/modules/reviews/repository';
import { CONFIDENTIALITY_LABEL } from '@/modules/documents/schema';

export const generateMetadata = pageTitle('Tinjauan saya');

/** DMS-FR-018: versions waiting for my decision (oldest first), and what I submitted that is still waiting. */
export default async function ReviewsPage() {
  const ctx = await requireTenantContext();
  const t = await getT();
  const repo = reviewRepo();
  const [queue, mine] = await Promise.all([ctx.role === 'staff' ? Promise.resolve([]) : repo.queue(ctx), repo.mySubmissions(ctx)]);
  const dateTime = new Intl.DateTimeFormat(t.intl, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
  const when = (d: Date | null) => (d ? dateTime.format(d) : '—');

  return (
    <>
      <PageHeader title={t('Tinjauan saya')} description={t('Versi dokumen yang menunggu keputusan Anda. Buka dokumennya untuk melihat isi, membandingkan versi, lalu menyetujui atau menolak.')} />
      <div className="space-y-6">
        {ctx.role !== 'staff' && <Card>
          <CardHeader><CardTitle>{t('Menunggu keputusan saya')}</CardTitle></CardHeader>
          {queue.length === 0
            ? <EmptyState icon={ClipboardCheck} title={t('Tidak ada tinjauan yang menunggu')} description={t('Versi yang diajukan kepada Anda akan muncul di sini dan Anda mendapat notifikasi.')} />
            : <Table>
              <THead><tr><TH>{t('Dokumen')}</TH><TH>{t('Versi')}</TH><TH className="hidden md:table-cell">{t('Diajukan oleh')}</TH><TH className="hidden md:table-cell">{t('Diajukan')}</TH></tr></THead>
              <TBody>{queue.map((r) => (
                <TR key={r.versionId} data-testid="review-row">
                  <TD><Link href={`/documents/${r.documentId}?v=${r.versionId}`} className="font-medium hover:underline">{r.number} · {r.title}</Link>
                    <p className="mt-1 flex flex-wrap gap-1">{r.isNew && <Badge tone="cyan">{t('Dokumen baru')}</Badge>}{r.confidentiality !== 'internal' && <Badge tone={r.confidentiality === 'confidential' ? 'danger' : 'warning'}>{t(CONFIDENTIALITY_LABEL[r.confidentiality])}</Badge>}</p>
                    {r.changeNote && <p className="mt-1 text-xs text-muted">{r.changeNote}</p>}</TD>
                  <TD className="tabular">v{r.versionNo}</TD>
                  <TD className="hidden md:table-cell">{r.submitterName ?? '—'}</TD>
                  <TD className="hidden whitespace-nowrap text-muted md:table-cell">{when(r.submittedAt)}</TD>
                </TR>
              ))}</TBody>
            </Table>}
        </Card>}
        <Card>
          <CardHeader><CardTitle>{t('Pengajuan saya')}</CardTitle></CardHeader>
          {mine.length === 0
            ? <p className="px-5 py-4 text-sm text-muted">{t('Tidak ada versi yang Anda ajukan yang masih menunggu.')}</p>
            : <Table>
              <THead><tr><TH>{t('Dokumen')}</TH><TH>{t('Versi')}</TH><TH>{t('Peninjau')}</TH><TH className="hidden md:table-cell">{t('Diajukan')}</TH></tr></THead>
              <TBody>{mine.map((r) => (
                <TR key={r.versionId} data-testid="submission-row">
                  <TD><Link href={`/documents/${r.documentId}`} className="font-medium hover:underline">{r.number} · {r.title}</Link></TD>
                  <TD className="tabular">v{r.versionNo}</TD>
                  <TD>{r.reviewerName ?? '—'}</TD>
                  <TD className="hidden whitespace-nowrap text-muted md:table-cell">{when(r.submittedAt)}</TD>
                </TR>
              ))}</TBody>
            </Table>}
        </Card>
      </div>
    </>
  );
}
