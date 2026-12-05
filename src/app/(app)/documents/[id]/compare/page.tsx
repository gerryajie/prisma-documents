import { FileText } from 'lucide-react';
import { notFound } from 'next/navigation';
import { Badge, Card, CardHeader, CardTitle, EmptyState } from '@/components/ui/display';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form';
import { DetailHeader } from '@/components/ui/page-parts';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { getT, pageTitle } from '@/i18n/server';
import { aiConfig } from '@/lib/ai-gateway';
import { ChangeSummaryCard } from '@/modules/ai/components';
import { requireTenantContext } from '@/modules/auth/context';
import type { DiffRow } from '@/modules/documents/compare';
import { formatBytes } from '@/modules/documents/format';
import { documentsRepo } from '@/modules/documents/repository';
import { CONFIDENTIALITY_LABEL, METADATA_LABEL, VERSION_STATUS_LABEL } from '@/modules/documents/schema';
import { NotFoundError } from '@/modules/shared/policy';

const isId = (v: string | undefined): v is string => !!v && /^[0-9a-f-]{36}$/i.test(v);

export const generateMetadata = pageTitle('Bandingkan versi');

/** AI actions on this page can take longer than the default function timeout (Vercel). */
export const maxDuration = 90;

/** DMS-FR-010: metadata changes and a line diff of the text between two versions of one document. */
export default async function ComparePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireTenantContext();
  const { id } = await params;
  if (!isId(id)) notFound();
  const sp = await searchParams;
  const repo = documentsRepo();
  const t = await getT();
  let doc, cmp;
  try {
    doc = await repo.get(ctx, id);
    if (doc.versions.length < 2) cmp = null;
    else {
      const a = isId(sp.a) ? sp.a : doc.versions[1]!.id, b = isId(sp.b) ? sp.b : doc.versions[0]!.id;
      cmp = await repo.compare(ctx, id, a, b);
    }
  } catch (err) { if (err instanceof NotFoundError) notFound(); throw err; }
  const date = new Intl.DateTimeFormat(t.intl, { dateStyle: 'medium', timeZone: 'Asia/Jakarta' });
  const dateTime = new Intl.DateTimeFormat(t.intl, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
  const show = (field: string, v: unknown): string => {
    if (v == null || v === '' || (Array.isArray(v) && v.length === 0)) return '—';
    if (field === 'confidentiality') return t(CONFIDENTIALITY_LABEL[v as keyof typeof CONFIDENTIALITY_LABEL]);
    if (field === 'effectiveDate' || field === 'expiryDate') return date.format(new Date(`${String(v)}T00:00:00+07:00`));
    return Array.isArray(v) ? v.join(', ') : String(v);
  };
  const header = <DetailHeader backHref={`/documents/${doc.id}`} backLabel={`${doc.number} · ${doc.title}`} title={t('Bandingkan versi')} subtitle={`${doc.number} · ${doc.title}`} />;
  if (!cmp) return <>{header}<Card><EmptyState icon={FileText} title={t('Belum ada versi lain untuk dibandingkan')} description={t('Perbandingan tersedia setelah dokumen punya minimal dua versi yang dapat Anda lihat.')} /></Card></>;
  const { a, b } = cmp;
  const versionLabel = (v: typeof a) => t('Versi {v}', { v: v.versionNo });

  return (
    <>
      {header}
      <form method="get" className="mb-6 flex flex-wrap items-end gap-3" aria-label={t('Pilih versi')}>
        {(['a', 'b'] as const).map((k) => (
          <label key={k} className="flex flex-col gap-1 text-sm font-medium">
            {k === 'a' ? t('Dari') : t('Ke')}
            <Select name={k} defaultValue={(k === 'a' ? a : b).id} className="min-w-48">
              {doc.versions.map((v) => <option key={v.id} value={v.id}>{t('Versi {v}', { v: v.versionNo })} · {t(VERSION_STATUS_LABEL[v.status] ?? v.status)}</option>)}
            </Select>
          </label>
        ))}
        <Button type="submit" variant="outline">{t('Bandingkan')}</Button>
      </form>

      <ChangeSummaryCard key={`${a.id}:${b.id}`} documentId={doc.id} aId={a.id} bId={b.id} from={a.versionNo} to={b.versionNo} enabled={aiConfig() !== null} blocked={doc.confidentiality === 'confidential'} />
      <div className="space-y-6">
        <Card>
          <CardHeader><CardTitle>{t('File')}</CardTitle></CardHeader>
          <Table>
            <THead><tr><TH className="w-48"><span className="sr-only">{t('Kolom')}</span></TH><TH>{versionLabel(a)}</TH><TH>{versionLabel(b)}</TH></tr></THead>
            <TBody>
              <TR><TD className="text-muted">{t('Nama file')}</TD><TD className="break-all">{a.fileName}</TD><TD className="break-all">{b.fileName}</TD></TR>
              <TR><TD className="text-muted">{t('Ukuran')}</TD><TD>{formatBytes(t, a.sizeBytes)}</TD><TD>{formatBytes(t, b.sizeBytes)}</TD></TR>
              <TR><TD className="text-muted">{t('Status')}</TD><TD>{t(VERSION_STATUS_LABEL[a.status] ?? a.status)}</TD><TD>{t(VERSION_STATUS_LABEL[b.status] ?? b.status)}</TD></TR>
              <TR><TD className="text-muted">{t('Diunggah')}</TD><TD>{dateTime.format(a.createdAt)}</TD><TD>{dateTime.format(b.createdAt)}</TD></TR>
              <TR><TD className="text-muted">{t('Catatan perubahan')}</TD><TD className="whitespace-pre-line">{a.changeNote ?? '—'}</TD><TD className="whitespace-pre-line">{b.changeNote ?? '—'}</TD></TR>
            </TBody>
          </Table>
          {cmp.sameFile && <p className="border-t px-5 py-3 text-sm text-muted" data-testid="same-file">{t('Kedua versi memakai file yang sama.')}</p>}
        </Card>

        <Card data-testid="metadata-changes">
          <CardHeader><CardTitle>{t('Perubahan metadata')}</CardTitle></CardHeader>
          {cmp.metadata.length === 0
            ? <p className="px-5 py-4 text-sm text-muted">{t('Metadata yang tercatat pada kedua versi sama.')}</p>
            : <Table>
              <THead><tr><TH className="w-48">{t('Kolom')}</TH><TH>{versionLabel(a)}</TH><TH>{versionLabel(b)}</TH></tr></THead>
              <TBody>{cmp.metadata.map((c) => (
                <TR key={c.field}><TD className="font-medium">{t(METADATA_LABEL[c.field]!)}</TD>
                  <TD className="whitespace-pre-line text-muted line-through decoration-danger/60">{show(c.field, c.before)}</TD>
                  <TD className="whitespace-pre-line">{show(c.field, c.after)}</TD></TR>
              ))}</TBody>
            </Table>}
        </Card>

        <Card data-testid="text-diff">
          <CardHeader className="items-center">
            <CardTitle>{t('Perbedaan teks')}</CardTitle>
            {cmp.text.kind === 'diff' && !cmp.text.identical && <span className="flex gap-2 text-sm">
              <Badge tone="success">{t('+{n} baris', { n: cmp.text.added })}</Badge><Badge tone="danger">{t('−{n} baris', { n: cmp.text.removed })}</Badge>
            </span>}
          </CardHeader>
          {cmp.text.kind === 'missing' && <p className="px-5 py-4 text-sm text-muted">{t('Teks tidak tersedia untuk salah satu versi (mis. gambar atau file yang teksnya tidak terbaca), jadi hanya metadata dan file yang dibandingkan.')}</p>}
          {cmp.text.kind === 'too_large' && <p className="px-5 py-4 text-sm text-muted">{t('Perbedaannya terlalu besar untuk ditampilkan. Unduh kedua versi untuk membandingkannya.')}</p>}
          {cmp.text.kind === 'diff' && cmp.text.identical && <p className="px-5 py-4 text-sm text-muted">{t('Teks kedua versi sama.')}</p>}
          {cmp.text.kind === 'diff' && !cmp.text.identical && <DiffTable rows={cmp.text.rows} skipLabel={(n) => t('{n} baris tidak berubah', { n })} addLabel={t('ditambahkan')} delLabel={t('dihapus')} />}
          {cmp.text.kind === 'diff' && cmp.text.truncated && <p className="border-t px-5 py-3 text-xs text-muted">{t('Hanya sebagian teks yang dibandingkan karena dokumennya sangat panjang.')}</p>}
        </Card>
      </div>
    </>
  );
}

function DiffTable({ rows, skipLabel, addLabel, delLabel }: { rows: DiffRow[]; skipLabel: (n: number) => string; addLabel: string; delLabel: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse font-mono text-xs leading-5">
        <tbody>
          {rows.map((r, i) => r.kind === 'skip'
            ? <tr key={i} className="bg-surface-muted text-muted"><td colSpan={4} className="px-3 py-1 text-center font-sans">⋯ {skipLabel(r.count)}</td></tr>
            : <tr key={i} data-diff={r.kind} className={r.kind === 'add' ? 'bg-success-soft' : r.kind === 'del' ? 'bg-danger-soft' : undefined}>
              <td className="w-10 select-none px-2 text-right text-muted tabular">{r.a ?? ''}</td>
              <td className="w-10 select-none px-2 text-right text-muted tabular">{r.b ?? ''}</td>
              <td className="w-5 select-none text-center" aria-label={r.kind === 'add' ? addLabel : r.kind === 'del' ? delLabel : undefined}>{r.kind === 'add' ? '+' : r.kind === 'del' ? '−' : ''}</td>
              <td className="whitespace-pre-wrap break-words pr-3">{r.text || ' '}</td>
            </tr>)}
        </tbody>
      </table>
    </div>
  );
}
