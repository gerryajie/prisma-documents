import { CalendarClock, ClipboardCheck, FileCheck2, Files, FolderTree, HardDrive } from 'lucide-react';
import Link from 'next/link';
import { Badge, Card, CardHeader, CardTitle, EmptyState, PageHeader, Progress, StatCard } from '@/components/ui/display';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { getT, pageTitle } from '@/i18n/server';
import { addDays, daysBetween } from '@/lib/dates';
import { requireAppSession } from '@/modules/auth/context';
import { dashboardRepo } from '@/modules/dashboard/repository';
import { STATUS_TONE, formatBytes } from '@/modules/documents/format';
import { DOCUMENT_STATUSES, EXPIRY_REMINDER_DAYS, STATUS_LABEL } from '@/modules/documents/schema';
import { categoryLabel } from '@/modules/org/defaults';
import { reviewRepo } from '@/modules/reviews/repository';

export const generateMetadata = pageTitle('Dashboard');

/** DMS-FR-017: what the caller may open, by category and status; expiring soon; my reviews; recent; storage (owner/admin). */
export default async function DashboardPage() {
  const session = await requireAppSession();
  const ctx = { tenantId: session.tenantId, userId: session.userId, role: session.role };
  const reviewer = ctx.role !== 'staff';
  const [t, data, queue] = await Promise.all([getT(), dashboardRepo().overview(ctx), reviewer ? reviewRepo().queue(ctx) : Promise.resolve([])]);
  const date = new Intl.DateTimeFormat(t.intl, { dateStyle: 'medium', timeZone: 'Asia/Jakarta' });
  const dateTime = new Intl.DateTimeFormat(t.intl, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
  const day = (d: string) => date.format(new Date(`${d}T00:00:00+07:00`));
  const n = (v: number | undefined) => t.num(v ?? 0);
  const until = addDays(data.today, EXPIRY_REMINDER_DAYS[0]);
  const expiringHref = `/documents?dateField=expiry&from=${data.today}&to=${until}&status=effective&sort=expiry`;
  const storagePct = data.storage ? (data.storage.usedBytes / data.storage.quotaBytes) * 100 : 0;

  return (
    <>
      <PageHeader title={t('Halo, {name}', { name: session.name.split(' ')[0]! })} description={t('Ringkasan dokumen {org} yang boleh Anda akses.', { org: session.tenantName })} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" data-testid="dashboard-stats">
        <StatCard label={t('Dokumen')} value={n(data.total)} hint={t('{n} diarsipkan', { n: n(data.totals.archived) })} icon={Files} />
        <StatCard label={t('Berlaku')} value={n(data.totals.effective)} hint={t('{n} kedaluwarsa', { n: n(data.totals.expired) })} icon={FileCheck2} />
        {reviewer
          ? <StatCard label={t('Menunggu tinjauan saya')} value={n(queue.length)} icon={ClipboardCheck} tone={queue.length ? 'ember' : 'brand'} />
          : <StatCard label={t('Draf dan ditinjau')} value={n((data.totals.draft ?? 0) + (data.totals.in_review ?? 0))} icon={ClipboardCheck} />}
        <StatCard label={t('Kedaluwarsa dalam 60 hari')} value={n(data.expiring.total)} icon={CalendarClock} tone={data.expiring.total ? 'ember' : 'brand'} />
      </div>

      <Card className="mt-6" data-testid="dashboard-categories">
        <CardHeader><CardTitle>{t('Dokumen per kategori dan status')}</CardTitle></CardHeader>
        {data.categories.length === 0
          ? <EmptyState icon={FolderTree} title={t('Belum ada dokumen')} description={t('Dokumen yang boleh Anda akses akan dihitung di sini.')} />
          : <Table>
            <THead><tr>
              <TH>{t('Kategori')}</TH>
              {DOCUMENT_STATUSES.map((s) => <TH key={s} className="text-right">{t(STATUS_LABEL[s])}</TH>)}
              <TH className="text-right">{t('Total')}</TH>
            </tr></THead>
            <TBody>
              {data.categories.map((c) => (
                <TR key={c.id} data-testid="category-row">
                  <TD className="font-medium">{categoryLabel(t, c.name)}</TD>
                  {DOCUMENT_STATUSES.map((s) => <TD key={s} className="tabular text-right">{c.counts[s]
                    ? <Link href={`/documents?category=${c.id}&status=${s}`} className="hover:underline" aria-label={`${categoryLabel(t, c.name)} · ${t(STATUS_LABEL[s])}: ${n(c.counts[s])}`}>{n(c.counts[s])}</Link>
                    : <span className="text-muted">0</span>}</TD>)}
                  <TD className="tabular text-right font-medium"><Link href={`/documents?category=${c.id}`} className="hover:underline">{n(c.total)}</Link></TD>
                </TR>
              ))}
              <TR className="bg-surface-muted/40">
                <TD className="font-medium">{t('Total')}</TD>
                {DOCUMENT_STATUSES.map((s) => <TD key={s} className="tabular text-right font-medium">{n(data.totals[s])}</TD>)}
                <TD className="tabular text-right font-semibold">{n(data.total)}</TD>
              </TR>
            </TBody>
          </Table>}
      </Card>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="min-w-0 space-y-6">
          <Card data-testid="dashboard-recent">
            <CardHeader className="items-center"><CardTitle>{t('Dokumen terbaru')}</CardTitle>
              <Link href="/documents" className="text-sm font-medium text-brand-600 hover:underline dark:text-cyan-300">{t('Semua dokumen')}</Link></CardHeader>
            {data.recent.length === 0
              ? <p className="border-t px-5 py-4 text-sm text-muted">{t('Belum ada dokumen.')}</p>
              : <ul className="divide-y border-t">{data.recent.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <Link href={`/documents/${d.id}`} className="block truncate font-medium hover:underline"><span className="tabular text-muted">{d.number}</span> · {d.title}</Link>
                    <p className="text-xs text-muted">{categoryLabel(t, d.categoryName)} · {dateTime.format(d.updatedAt)}</p>
                  </div>
                  <Badge tone={STATUS_TONE[d.status]}>{t(STATUS_LABEL[d.status])}</Badge>
                </li>
              ))}</ul>}
          </Card>
        </div>

        <div className="space-y-6">
          <Card data-testid="dashboard-expiring">
            <CardHeader className="items-center"><CardTitle>{t('Akan kedaluwarsa')}</CardTitle>
              {data.expiring.total > 0 && <Link href={expiringHref} className="text-sm font-medium text-brand-600 hover:underline dark:text-cyan-300">{t('Lihat semua')}</Link>}</CardHeader>
            {data.expiring.rows.length === 0
              ? <p className="border-t px-5 py-4 text-sm text-muted">{t('Tidak ada dokumen yang kedaluwarsa dalam 60 hari.')}</p>
              : <ul className="divide-y border-t">{data.expiring.rows.map((d) => { const left = daysBetween(data.today, d.expiryDate!); return (
                <li key={d.id} className="px-5 py-3" data-testid="expiring-row">
                  <Link href={`/documents/${d.id}`} className="block truncate font-medium hover:underline"><span className="tabular text-muted">{d.number}</span> · {d.title}</Link>
                  <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                    <Badge tone={left <= 7 ? 'danger' : left <= 30 ? 'warning' : 'neutral'}>{left === 0 ? t('Hari ini') : t('{n} hari lagi', { n: left })}</Badge>
                    {day(d.expiryDate!)} · {d.ownerName}
                  </p>
                </li>
              ); })}</ul>}
          </Card>

          {reviewer && <Card data-testid="dashboard-reviews">
            <CardHeader className="items-center"><CardTitle>{t('Menunggu tinjauan saya')}</CardTitle>
              {queue.length > 0 && <Link href="/reviews" className="text-sm font-medium text-brand-600 hover:underline dark:text-cyan-300">{t('Tinjauan saya')}</Link>}</CardHeader>
            {queue.length === 0
              ? <p className="border-t px-5 py-4 text-sm text-muted">{t('Tidak ada tinjauan yang menunggu')}</p>
              : <ul className="divide-y border-t">{queue.slice(0, 5).map((r) => (
                <li key={r.versionId} className="px-5 py-3">
                  <Link href={`/documents/${r.documentId}?v=${r.versionId}`} className="block truncate font-medium hover:underline"><span className="tabular text-muted">{r.number}</span> · {r.title}</Link>
                  <p className="text-xs text-muted">{t('Versi {v}', { v: r.versionNo })} · {r.submitterName ?? '—'}{r.submittedAt ? ` · ${dateTime.format(r.submittedAt)}` : ''}</p>
                </li>
              ))}</ul>}
          </Card>}

          {data.storage && <Card data-testid="dashboard-storage">
            <CardHeader><CardTitle>{t('Penyimpanan')}</CardTitle></CardHeader>
            <div className="space-y-2 border-t px-5 py-4">
              <div className="flex items-center gap-2 text-sm"><HardDrive className="size-4 text-muted" aria-hidden="true" />
                <span className="tabular">{t('{used} dari {quota} terpakai', { used: formatBytes(t, data.storage.usedBytes), quota: formatBytes(t, data.storage.quotaBytes) })}</span>
                <span className="tabular ml-auto text-muted">{new Intl.NumberFormat(t.intl, { style: 'percent', maximumFractionDigits: 1 }).format(storagePct / 100)}</span>
              </div>
              <Progress value={storagePct} label={t('Penyimpanan')} />
              <p className="text-xs text-muted">{t('Batas per file {mb} MB.', { mb: t.num(data.storage.maxBytes / (1024 * 1024)) })}</p>
            </div>
          </Card>}
        </div>
      </div>
    </>
  );
}
