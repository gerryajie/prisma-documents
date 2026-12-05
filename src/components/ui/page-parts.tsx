import Link from 'next/link';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardHeader, CardTitle, EmptyState } from '@/components/ui/display';
import { Input } from '@/components/ui/form';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { getT } from '@/i18n/server';

/** GET filter toolbar: search box + extra filter controls; state lives in the URL. */
export async function ListToolbar({ basePath, q, placeholder, filtered, hideSearch, children }: {
  basePath: string; q?: string; placeholder: string; filtered: boolean; hideSearch?: boolean; children?: React.ReactNode;
}) {
  const t = await getT();
  return (
    <form className="flex flex-col gap-3 border-b p-4 sm:flex-row sm:flex-wrap sm:items-center" role="search">
      {!hideSearch && <Input name="q" defaultValue={q ?? ''} placeholder={placeholder} aria-label={t('Cari')} className="sm:max-w-xs" />}
      {children}
      <div className="flex gap-2">
        <Button type="submit" variant="secondary">{t('Terapkan')}</Button>
        {filtered && <Button asChild variant="ghost"><Link href={basePath}>{t('Reset')}</Link></Button>}
      </div>
    </form>
  );
}

export function DetailHeader({ backHref, backLabel, title, subtitle, badges, actions, record = false }: {
  backHref: string; backLabel: string; title: string; subtitle?: React.ReactNode; badges?: React.ReactNode; actions?: React.ReactNode;
  /** The title is record data (a document or folder name), not interface text (`data-record`, checked by the sweep). */
  record?: boolean;
}) {
  return (
    <>
      <Link href={backHref} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-foreground"><ArrowLeft className="size-4" /> {backLabel}</Link>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2"><h1 className="text-xl font-semibold tracking-tight sm:text-2xl" data-record={record || undefined}>{title}</h1>{badges}</div>
          {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </>
  );
}

export function InfoCard({ title, items, className }: { title: string; items: [string, React.ReactNode][]; className?: string }) {
  return (
    <Card className={className}>
      <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
      <CardContent>
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          {items.map(([k, v]) => (<div key={k}><dt className="text-xs font-medium uppercase tracking-wide text-muted">{k}</dt><dd className="mt-1 text-sm">{v}</dd></div>))}
        </dl>
      </CardContent>
    </Card>
  );
}

export const linkOr = (href: string | null | undefined, text: string | null | undefined, kind: 'mailto' | 'tel' | 'url' = 'url') =>
  text ? <a href={kind === 'url' ? href ?? text : `${kind}:${text}`} target={kind === 'url' ? '_blank' : undefined} rel="noreferrer" className="text-primary hover:underline">{text}</a> : '—';

/** Page-based pagination that preserves the current query string. */
export async function Pagination({ page, pageSize, total, basePath, params }: {
  page: number; pageSize: number; total: number; basePath: string; params: Record<string, string | undefined>;
}) {
  const t = await getT();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => {
    const q = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => Boolean(e[1])));
    q.set('page', String(p));
    return `${basePath}?${q.toString()}`;
  };
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const nav = 'inline-flex size-8 items-center justify-center rounded-md border bg-surface text-muted hover:bg-surface-muted hover:text-foreground aria-disabled:pointer-events-none aria-disabled:opacity-40';
  return (
    <nav className="flex items-center justify-between gap-3 border-t px-4 py-3 text-[13px] text-muted" aria-label={t('Paginasi')}>
      <span className="tabular">{t('{from}–{to} dari {total}', { from: t.num(from), to: t.num(to), total: t.num(total) })}</span>
      <div className="flex items-center gap-2">
        <Link href={href(page - 1)} className={nav} aria-disabled={page <= 1} aria-label={t('Halaman sebelumnya')} tabIndex={page <= 1 ? -1 : undefined}><ChevronLeft className="size-4" /></Link>
        <span className="tabular min-w-16 text-center">{page} / {pages}</span>
        <Link href={href(page + 1)} className={nav} aria-disabled={page >= pages} aria-label={t('Halaman berikutnya')} tabIndex={page >= pages ? -1 : undefined}><ChevronRight className="size-4" /></Link>
      </div>
    </nav>
  );
}
