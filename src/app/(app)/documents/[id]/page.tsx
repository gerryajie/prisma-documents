import { Download, FilePlus2, FileText, GitCompareArrows } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Badge, Card, CardHeader, CardTitle, EmptyState } from '@/components/ui/display';
import { Button } from '@/components/ui/button';
import { Flash } from '@/components/ui/flash';
import { DetailHeader, InfoCard } from '@/components/ui/page-parts';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { getT } from '@/i18n/server';
import { requireTenantContext } from '@/modules/auth/context';
import { DiscardDraftButton, EditMetadataButton, RestoreVersionButton } from '@/modules/documents/components';
import { formatBytes } from '@/modules/documents/format';
import { documentsRepo } from '@/modules/documents/repository';
import { CONFIDENTIALITY_LABEL, STATUS_LABEL, VERSION_STATUS_LABEL, type DocumentStatus } from '@/modules/documents/schema';
import { categoryLabel } from '@/modules/org/defaults';
import { NotFoundError } from '@/modules/shared/policy';

const STATUS_TONE: Record<DocumentStatus, 'neutral' | 'cyan' | 'success' | 'warning'> = { draft: 'neutral', in_review: 'cyan', effective: 'success', rejected: 'warning' };
const CONF_TONE = { internal: 'neutral', restricted: 'warning', confidential: 'danger' } as const;
const VERSION_TONE: Record<string, 'neutral' | 'cyan' | 'success' | 'warning'> = { draft: 'neutral', in_review: 'cyan', approved: 'success', rejected: 'warning', superseded: 'neutral' };

async function load(id: string) {
  const ctx = await requireTenantContext();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  try { return await documentsRepo().get(ctx, id); } catch (err) { if (err instanceof NotFoundError) notFound(); throw err; }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const doc = await load((await params).id);
  return { title: `${doc.number} · ${doc.title}` };
}

/** DMS-FR-007/009/013: metadata, version history, preview and download of one document. */
export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const doc = await load((await params).id);
  const t = await getT();
  const date = new Intl.DateTimeFormat(t.intl, { dateStyle: 'medium', timeZone: 'Asia/Jakarta' });
  const dateTime = new Intl.DateTimeFormat(t.intl, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
  const day = (d: string | null) => (d ? date.format(new Date(`${d}T00:00:00+07:00`)) : '—');
  // Preview the version in force; before the first approval, the newest version the caller may see.
  const shown = doc.versions.find((v) => v.id === doc.currentVersionId) ?? doc.versions[0];
  const src = shown ? `/api/files/${shown.id}?mode=view` : null;
  const kind = shown?.mimeType.startsWith('image/') ? 'image' : shown && (shown.mimeType === 'application/pdf' || shown.mimeType.startsWith('text/')) ? 'frame' : 'none';

  return (
    <>
      <Flash messages={{ uploaded: t('Dokumen diunggah sebagai draf'), version: t('Versi baru disimpan sebagai draf') }} />
      <DetailHeader backHref={doc.folder.visible ? `/folders/${doc.folder.id}` : '/folders'} backLabel={doc.folder.visible ? doc.folder.name : t('Semua folder')}
        title={doc.title} subtitle={<span data-testid="document-number">{doc.number}</span>}
        badges={<>
          <Badge tone={STATUS_TONE[doc.status]} data-testid="document-status">{t(STATUS_LABEL[doc.status])}</Badge>
          <Badge tone={CONF_TONE[doc.confidentiality]}>{t(CONFIDENTIALITY_LABEL[doc.confidentiality])}</Badge>
        </>}
        actions={<>
          {shown && <Button asChild variant="outline"><a href={`/api/files/${shown.id}?mode=download`} data-testid="download-current"><Download /> {t('Unduh')}</a></Button>}
          {doc.can.edit && <EditMetadataButton documentId={doc.id} canChangeConfidentiality={doc.can.changeConfidentiality} initial={{
            title: doc.title, description: doc.description, confidentiality: doc.confidentiality, effectiveDate: doc.effectiveDate, expiryDate: doc.expiryDate, tags: doc.tags.join(', '),
          }} />}
          {doc.can.newVersion && <Button asChild><Link href={`/documents/${doc.id}/versions/new`}><FilePlus2 /> {t('Unggah versi baru')}</Link></Button>}
        </>} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader><CardTitle>{shown ? t('Pratinjau versi {v}', { v: shown.versionNo }) : t('Pratinjau')}</CardTitle></CardHeader>
            {kind === 'frame' && src && <iframe src={src} title={t('Pratinjau {name}', { name: shown!.fileName })} className="h-[70vh] w-full border-t bg-white" data-testid="preview-frame" />}
            {/* eslint-disable-next-line @next/next/no-img-element -- private, access-checked file: never through the image optimizer */}
            {kind === 'image' && src && <div className="border-t p-4"><img src={src} alt={shown!.fileName} className="mx-auto max-h-[70vh]" data-testid="preview-image" /></div>}
            {kind === 'none' && <EmptyState icon={FileText} title={t('Pratinjau tidak tersedia untuk tipe file ini')} description={t('Unduh file untuk membukanya.')} />}
          </Card>
          <Card>
            <CardHeader className="items-center">
              <CardTitle>{t('Riwayat versi')}</CardTitle>
              {doc.versions.length > 1 && <Button asChild variant="outline"><Link href={`/documents/${doc.id}/compare?a=${doc.versions[1]!.id}&b=${doc.versions[0]!.id}`} data-testid="compare-versions"><GitCompareArrows /> {t('Bandingkan versi')}</Link></Button>}
            </CardHeader>
            {doc.can.edit && doc.openVersionNo && <p className="border-b px-5 py-3 text-sm text-muted" data-testid="open-version-note">
              {t('Versi baru dapat diunggah setelah draf versi {v} ditinjau atau dibuang.', { v: doc.openVersionNo })}</p>}
            <Table>
              <THead><tr><TH>{t('Versi')}</TH><TH>{t('File')}</TH><TH className="hidden md:table-cell">{t('Diunggah')}</TH><TH>{t('Status')}</TH><TH><span className="sr-only">{t('Aksi')}</span></TH></tr></THead>
              <TBody>
                {doc.versions.map((v, i) => { const prev = doc.versions[i + 1]; const cmpLabel = prev ? t('Bandingkan versi {a} dengan {b}', { a: prev.versionNo, b: v.versionNo }) : ''; return (
                  <TR key={v.id} data-testid="version-row">
                    <TD className="tabular font-medium">v{v.versionNo}</TD>
                    <TD>
                      <p className="break-all">{v.fileName}</p>
                      <p className="text-xs text-muted">{formatBytes(t, v.sizeBytes)}{v.restoredFrom ? ` · ${t('Dipulihkan dari versi {v}', { v: v.restoredFrom })}` : ''}</p>
                      {v.changeNote && <p className="mt-1 whitespace-pre-line text-sm" data-testid="change-note">{v.changeNote}</p>}
                    </TD>
                    <TD className="hidden whitespace-nowrap text-muted md:table-cell">{v.uploaderName}<br /><span className="text-xs">{dateTime.format(v.createdAt)}</span></TD>
                    <TD><Badge tone={VERSION_TONE[v.status] ?? 'neutral'}>{t(VERSION_STATUS_LABEL[v.status] ?? v.status)}</Badge></TD>
                    <TD><div className="flex justify-end gap-1">
                      {prev && <Button asChild variant="ghost" size="icon"><Link href={`/documents/${doc.id}/compare?a=${prev.id}&b=${v.id}`} aria-label={cmpLabel} title={cmpLabel}><GitCompareArrows /></Link></Button>}
                      {doc.can.restore.includes(v.id) && <RestoreVersionButton documentId={doc.id} versionId={v.id} versionNo={v.versionNo} nextVersionNo={doc.latestVersionNo + 1} />}
                      {doc.can.discard.includes(v.id) && <DiscardDraftButton documentId={doc.id} versionId={v.id} versionNo={v.versionNo} />}
                      <Button asChild variant="ghost" size="icon"><a href={`/api/files/${v.id}?mode=download`} aria-label={t('Unduh versi {v}', { v: v.versionNo })} title={t('Unduh versi {v}', { v: v.versionNo })}><Download /></a></Button>
                    </div></TD>
                  </TR>
                ); })}
              </TBody>
            </Table>
          </Card>
        </div>
        <div className="space-y-6">
          <InfoCard title={t('Informasi dokumen')} items={[
            [t('Nomor'), doc.number],
            [t('Kategori'), categoryLabel(t, doc.categoryName)],
            [t('Folder'), doc.folder.name],
            [t('Pemilik dokumen'), doc.ownerName],
            [t('Departemen'), doc.departmentName ?? '—'],
            [t('Tanggal berlaku'), day(doc.effectiveDate)],
            [t('Tanggal kedaluwarsa'), day(doc.expiryDate)],
            [t('Tag'), doc.tags.length ? <span className="flex flex-wrap gap-1">{doc.tags.map((x) => <Badge key={x} tone="neutral">{x}</Badge>)}</span> : '—'],
          ]} />
          {doc.description && <Card><CardHeader><CardTitle>{t('Deskripsi')}</CardTitle></CardHeader><p className="whitespace-pre-line border-t px-5 py-4 text-sm">{doc.description}</p></Card>}
        </div>
      </div>
    </>
  );
}
