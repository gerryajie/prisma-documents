import { Archive, CalendarX2, ClipboardCheck, Download, Eye, FilePlus2, FileText, GitCompareArrows, UserCheck } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Badge, Card, CardHeader, CardTitle, EmptyState } from '@/components/ui/display';
import { Button } from '@/components/ui/button';
import { Flash } from '@/components/ui/flash';
import { DetailHeader, InfoCard } from '@/components/ui/page-parts';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { getT } from '@/i18n/server';
import { requireTenantContext } from '@/modules/auth/context';
import {
  AppointUserButton, ApproveVersionButton, DiscardDraftButton, RemoveAppointeeButton, EditMetadataButton, FollowButton, ReassignReviewerButton, RejectVersionButton, RestoreVersionButton, SubmitReviewButton,
  WithdrawReviewButton,
} from '@/modules/documents/components';
import { STATUS_TONE, formatBytes } from '@/modules/documents/format';
import { ArchiveButton, TrashButton, UnarchiveButton } from '@/modules/lifecycle/components';
import { documentsRepo } from '@/modules/documents/repository';
import { reviewRepo } from '@/modules/reviews/repository';
import { CONFIDENTIALITY_LABEL, STATUS_LABEL, VERSION_STATUS_LABEL } from '@/modules/documents/schema';
import { categoryLabel } from '@/modules/org/defaults';
import { NotFoundError, canManageUsers } from '@/modules/shared/policy';
import { describeChange } from '@/modules/audit/describe';
import { describeAction } from '@/modules/audit/labels';
import { auditListParams, auditRepo } from '@/modules/audit/repository';
import { ROLE_LABEL } from '@/components/layout/nav';
import { aiConfig } from '@/lib/ai-gateway';
import { DocumentAiPanel } from '@/modules/ai/components';

const CONF_TONE = { internal: 'neutral', restricted: 'warning', confidential: 'danger' } as const;
const VERSION_TONE: Record<string, 'neutral' | 'cyan' | 'success' | 'warning'> = { draft: 'neutral', in_review: 'cyan', approved: 'success', rejected: 'warning', superseded: 'neutral' };

async function load(id: string) {
  const ctx = await requireTenantContext();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  try { return { ctx, ...await documentsRepo().get(ctx, id) }; } catch (err) { if (err instanceof NotFoundError) notFound(); throw err; }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const doc = await load((await params).id);
  return { title: `${doc.number} · ${doc.title}` };
}

/** AI actions on this page can take longer than the default function timeout (Vercel). */
export const maxDuration = 90;

/** DMS-FR-007/009/011/013: metadata, review, version history, preview and download of one document. */
export default async function DocumentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { ctx, ...doc } = await load((await params).id);
  const wanted = (await searchParams).v;
  const open = doc.openVersion;
  const [reviewers, appointees, activity, t] = await Promise.all([
    open && (doc.review.submit || doc.review.reassign) ? reviewRepo().reviewerOptions(ctx, open.id) : [],
    doc.can.appoint ? documentsRepo().appointees(ctx, doc.id) : null,
    canManageUsers(ctx) ? auditRepo().list(ctx, auditListParams.parse({ document: doc.id }), 6, { changesOnly: true }) : null,
    getT(),
  ]);
  const date = new Intl.DateTimeFormat(t.intl, { dateStyle: 'medium', timeZone: 'Asia/Jakarta' });
  const dateTime = new Intl.DateTimeFormat(t.intl, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
  const day = (d: string | null) => (d ? date.format(new Date(`${d}T00:00:00+07:00`)) : '—');
  // Preview the version asked for (`?v=`), else the version in force, else the newest version the caller may see.
  const shown = doc.versions.find((v) => v.id === wanted) ?? doc.versions.find((v) => v.id === doc.currentVersionId) ?? doc.versions[0];
  const src = shown ? `/api/files/${shown.id}?mode=view` : null;
  const kind = shown?.mimeType.startsWith('image/') ? 'image' : shown && (shown.mimeType === 'application/pdf' || shown.mimeType.startsWith('text/')) ? 'frame' : 'none';

  return (
    <>
      <Flash messages={{ uploaded: t('Dokumen diunggah sebagai draf'), version: t('Versi baru disimpan sebagai draf') }} />
      <DetailHeader record backHref={doc.folder.visible ? `/folders/${doc.folder.id}` : '/folders'} backLabel={doc.folder.visible ? doc.folder.name : t('Semua folder')}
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
          <FollowButton documentId={doc.id} following={doc.following} />
          {doc.can.archive && <ArchiveButton documentId={doc.id} />}
          {doc.can.unarchive && <UnarchiveButton documentId={doc.id} />}
          {doc.can.trash && <TrashButton documentId={doc.id} />}
          {doc.can.newVersion && <Button asChild><Link href={`/documents/${doc.id}/versions/new`}><FilePlus2 /> {t('Unggah versi baru')}</Link></Button>}
        </>} />

      {doc.archivedAt && <Card className="mb-6" data-testid="archived-note"><div className="flex items-start gap-3 px-5 py-4 text-sm">
        <Archive className="mt-0.5 size-5 shrink-0 text-muted" aria-hidden="true" />
        <p>{t('Diarsipkan {date}. Dokumen tetap dapat dibaca, tetapi tidak dapat diubah sampai arsipnya dibuka.', { date: dateTime.format(doc.archivedAt) })}
          {doc.can.trash ? ` ${t('Dokumen yang diarsipkan dapat dihapus.')}` : ''}</p>
      </div></Card>}
      {doc.status === 'expired' && <Card className="mb-6" data-testid="expired-note"><div className="flex items-start gap-3 px-5 py-4 text-sm">
        <CalendarX2 className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden="true" />
        <p>{t('Masa berlaku dokumen ini habis pada {date}. Unggah versi baru dengan tanggal kedaluwarsa baru, atau arsipkan dokumen ini.', { date: day(doc.expiryDate) })}</p>
      </div></Card>}

      {open && <Card className="mb-6" data-testid="review-panel">
        <div className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <ClipboardCheck className="mt-0.5 size-5 shrink-0 text-muted" aria-hidden="true" />
            <div className="text-sm">
              {open.status === 'draft'
                ? <p className="font-medium">{t('Draf versi {v} belum diajukan untuk ditinjau.', { v: open.versionNo })}</p>
                : <p className="font-medium">{open.reviewerId === ctx.userId
                  ? t('Versi {v} menunggu keputusan Anda.', { v: open.versionNo })
                  : t('Versi {v} menunggu tinjauan {name}.', { v: open.versionNo, name: open.reviewerName ?? '—' })}</p>}
              <p className="text-muted">{open.status === 'in_review' && open.submittedAt
                ? t('Diajukan {date}. Versi yang berlaku sekarang tetap dipakai sampai versi ini disetujui.', { date: dateTime.format(open.submittedAt) })
                : open.versionNo > 1 || doc.currentVersionId ? t('Versi yang berlaku sekarang tetap dipakai sampai versi ini disetujui.') : t('Pembaca baru dapat melihat dokumen ini setelah versi pertamanya disetujui.')}</p>
              {doc.review.submit && reviewers.length === 0 && <p className="mt-1 text-warning">{t('Belum ada peninjau yang memenuhi syarat: perlu Pemilik, Admin, atau manajer dengan hak Kelola atas folder ini selain pengunggah.')}</p>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {shown?.id !== open.id && <Button asChild variant="ghost"><Link href={`/documents/${doc.id}?v=${open.id}`} data-testid="preview-open"><Eye /> {t('Pratinjau versi {v}', { v: open.versionNo })}</Link></Button>}
            {doc.review.submit && reviewers.length > 0 && <SubmitReviewButton documentId={doc.id} versionId={open.id} versionNo={open.versionNo} reviewers={reviewers} />}
            {doc.review.withdraw && <WithdrawReviewButton documentId={doc.id} versionId={open.id} versionNo={open.versionNo} />}
            {doc.review.reassign && <ReassignReviewerButton documentId={doc.id} versionId={open.id} reviewers={reviewers} currentId={open.reviewerId} />}
            {doc.review.decide && <><RejectVersionButton documentId={doc.id} versionId={open.id} versionNo={open.versionNo} /><ApproveVersionButton documentId={doc.id} versionId={open.id} versionNo={open.versionNo} /></>}
          </div>
        </div>
      </Card>}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader><CardTitle>{shown ? t('Pratinjau versi {v}', { v: shown.versionNo }) : t('Pratinjau')}</CardTitle></CardHeader>
            {kind === 'frame' && src && <iframe src={src} title={t('Pratinjau {name}', { name: shown!.fileName })} className="h-[70vh] w-full border-t bg-white" data-testid="preview-frame" />}
            {/* eslint-disable-next-line @next/next/no-img-element -- private, access-checked file: never through the image optimizer */}
            {kind === 'image' && src && <div className="border-t p-4"><img src={src} alt={shown!.fileName} className="mx-auto max-h-[70vh]" data-testid="preview-image" /></div>}
            {kind === 'none' && <EmptyState icon={FileText} title={t('Pratinjau tidak tersedia untuk tipe file ini')} description={t('Unduh file untuk membukanya.')} />}
          </Card>
          {shown && <DocumentAiPanel documentId={doc.id} versionId={shown.id} versionNo={shown.versionNo} enabled={aiConfig() !== null}
            blocked={doc.confidentiality === 'confidential' ? 'confidential' : !shown.hasText ? 'no_text' : null} />}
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
                    <TD className="tabular font-medium"><Link href={`/documents/${doc.id}?v=${v.id}`} className="hover:underline" aria-label={t('Pratinjau versi {v}', { v: v.versionNo })} aria-current={shown?.id === v.id ? 'true' : undefined}>v{v.versionNo}</Link></TD>
                    <TD>
                      <p className="break-all">{v.fileName}</p>
                      <p className="text-xs text-muted">{formatBytes(t, v.sizeBytes)}{v.restoredFrom ? ` · ${t('Dipulihkan dari versi {v}', { v: v.restoredFrom })}` : ''}</p>
                      {v.changeNote && <p className="mt-1 whitespace-pre-line text-sm" data-testid="change-note">{v.changeNote}</p>}
                      {v.decidedByName && (v.status === 'rejected' || v.decisionNote) && <p className={`mt-1 whitespace-pre-line text-xs ${v.status === 'rejected' ? 'text-danger' : 'text-muted'}`} data-testid="decision-note">
                        {v.status === 'rejected' ? t('Ditolak oleh {name}', { name: v.decidedByName }) : t('Disetujui oleh {name}', { name: v.decidedByName })}{v.decisionNote ? `: ${v.decisionNote}` : ''}</p>}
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
          {appointees && <Card data-testid="appointees">
            <CardHeader className="items-center"><CardTitle>{t('Ditunjuk langsung')}</CardTitle>
              {appointees.candidates.length > 0 && <AppointUserButton documentId={doc.id} candidates={appointees.candidates} />}</CardHeader>
            <p className="border-t px-5 py-3 text-xs text-muted">{doc.currentVersionId
              ? t('Dapat membaca versi yang berlaku tanpa akses ke folder, juga bila dokumen Rahasia.')
              : t('Dapat membaca dokumen ini setelah versi pertamanya disetujui, tanpa akses ke folder.')}</p>
            {appointees.rows.length === 0
              ? <p className="border-t px-5 py-3 text-sm text-muted">{t('Belum ada yang ditunjuk.')}</p>
              : <ul className="divide-y border-t">{appointees.rows.map((a) => (
                <li key={a.userId} className="flex items-center justify-between gap-2 px-5 py-2" data-testid="appointee-row">
                  <span className="flex min-w-0 items-center gap-2 text-sm"><UserCheck className="size-4 shrink-0 text-muted" aria-hidden="true" />
                    <span className="truncate">{a.name}</span><span className="text-xs text-muted">{t(ROLE_LABEL[a.role])}</span>
                    {!a.isActive && <Badge tone="neutral">{t('Nonaktif')}</Badge>}</span>
                  <RemoveAppointeeButton documentId={doc.id} userId={a.userId} name={a.name} />
                </li>
              ))}</ul>}
          </Card>}
          {activity && <Card data-testid="document-activity">
            <CardHeader className="items-center"><CardTitle>{t('Aktivitas')}</CardTitle>
              <Link href={`/settings/audit?document=${doc.id}`} className="text-sm font-medium text-brand-600 hover:underline dark:text-cyan-300">{t('Log audit')}</Link></CardHeader>
            <p className="border-t px-5 py-2 text-xs text-muted">{t('Perubahan terakhir. Pratinjau dan unduhan ada di log audit.')}</p>
            <ul className="divide-y border-t">{activity.rows.map((r) => { const change = describeChange(t, r.action, r.details); return (
              <li key={r.id} className="px-5 py-2.5 text-sm">
                <p><span className="font-medium">{r.actorName ?? t('Sistem')}</span> {t(describeAction(r.action).verb)}</p>
                <p className="text-xs text-muted">{change ? `${change} · ` : ''}{dateTime.format(r.createdAt)}</p>
              </li>
            ); })}</ul>
          </Card>}
        </div>
      </div>
    </>
  );
}
