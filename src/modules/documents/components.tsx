'use client';

import { Bell, BellOff, Check, History, Send, Trash2, Undo2, UserMinus, UserPlus, UserRoundCog, X } from 'lucide-react';
import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { EditEntityButton, EntityForm, type FieldsRenderer } from '@/components/ui/entity';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { ConfirmDialog, Dialog, DialogContent, DialogTrigger } from '@/components/ui/overlay';
import { useToast } from '@/components/ui/toast';
import { useT } from '@/i18n/client';
import type { Confidentiality } from '@/modules/access/policy';
import {
  appointUserAction, approveVersionAction, discardDraftAction, unappointUserAction, reassignReviewerAction, rejectVersionAction, restoreVersionAction, setFollowingAction, submitReviewAction, updateMetadataAction,
  withdrawReviewAction,
} from './actions';
import { CONFIDENTIALITY, CONFIDENTIALITY_HINT, CONFIDENTIALITY_LABEL } from './schema';

export interface MetadataInitial {
  title: string; description: string | null; confidentiality: Confidentiality; effectiveDate: string | null; expiryDate: string | null; tags: string;
}

/** DMS-FR-007: edit title, description, confidentiality (owner or Kelola), dates and tags. */
export function EditMetadataButton({ documentId, initial, canChangeConfidentiality }: { documentId: string; initial: MetadataInitial; canChangeConfidentiality: boolean }) {
  const t = useT();
  const fields: FieldsRenderer = function MetadataFields({ errors: e, val }) {
    const [conf, setConf] = useState<Confidentiality>((val('confidentiality') as Confidentiality) || initial.confidentiality);
    return (
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('Judul')} error={e.title} required className="sm:col-span-2">
          {(p) => <Input {...p} name="title" defaultValue={val('title')} maxLength={200} autoFocus />}
        </Field>
        <Field label={t('Kerahasiaan')} error={e.confidentiality} required className="sm:col-span-2"
          hint={canChangeConfidentiality ? t(CONFIDENTIALITY_HINT[conf]) : t('Hanya pemilik dokumen atau yang punya hak Kelola yang dapat mengubah kerahasiaan.')}>
          {(p) => <>
            <Select {...p} name={canChangeConfidentiality ? 'confidentiality' : undefined} defaultValue={conf} disabled={!canChangeConfidentiality}
              onChange={(ev) => setConf(ev.target.value as Confidentiality)}>
              {CONFIDENTIALITY.map((c) => <option key={c} value={c}>{t(CONFIDENTIALITY_LABEL[c])}</option>)}
            </Select>
            {!canChangeConfidentiality && <input type="hidden" name="confidentiality" value={initial.confidentiality} />}
          </>}
        </Field>
        <Field label={t('Tanggal berlaku')} error={e.effectiveDate}>{(p) => <Input {...p} type="date" name="effectiveDate" defaultValue={val('effectiveDate')} />}</Field>
        <Field label={t('Tanggal kedaluwarsa')} error={e.expiryDate}>{(p) => <Input {...p} type="date" name="expiryDate" defaultValue={val('expiryDate')} />}</Field>
        <Field label={t('Tag')} error={e.tags} hint={t('Pisahkan dengan koma, mis. gudang, penerimaan.')} className="sm:col-span-2">
          {(p) => <Input {...p} name="tags" defaultValue={val('tags')} />}
        </Field>
        <Field label={t('Deskripsi')} error={e.description} className="sm:col-span-2">
          {(p) => <Textarea {...p} name="description" rows={3} defaultValue={val('description')} maxLength={2000} />}
        </Field>
      </div>
    );
  };
  return <EditEntityButton title={t('Ubah metadata dokumen')} action={updateMetadataAction.bind(null, documentId)} initial={{ ...initial }}
    fields={fields} successMessage={t('Metadata disimpan')} />;
}

/** DMS-FR-009: an older version comes back as a new draft (the change note is required and prefilled). */
export function RestoreVersionButton({ documentId, versionId, versionNo, nextVersionNo }: { documentId: string; versionId: string; versionNo: number; nextVersionNo: number }) {
  const t = useT();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const label = t('Pulihkan versi {v}', { v: versionNo });
  const fields: FieldsRenderer = ({ errors: e, val }) => (
    <Field label={t('Catatan perubahan')} error={e.changeNote} required>
      {(p) => <Textarea {...p} name="changeNote" rows={3} defaultValue={val('changeNote')} maxLength={500} autoFocus />}
    </Field>
  );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="ghost" size="icon" aria-label={label} title={label} data-testid="restore-version"><History /></Button></DialogTrigger>
      <DialogContent title={label} description={t('File versi {v} disalin menjadi draf versi {next}. Riwayat tidak ditimpa; draf perlu ditinjau sebelum berlaku.', { v: versionNo, next: nextVersionNo })}>
        <EntityForm action={restoreVersionAction.bind(null, documentId, versionId)} initial={{ changeNote: t('Dipulihkan dari versi {v}', { v: versionNo }) }}
          fields={fields} submitLabel={t('Pulihkan sebagai draf')} onDone={() => { setOpen(false); toast({ tone: 'success', title: t('Versi {v} dipulihkan sebagai draf versi {next}', { v: versionNo, next: nextVersionNo }) }); }} />
      </DialogContent>
    </Dialog>
  );
}

export function DiscardDraftButton({ documentId, versionId, versionNo }: { documentId: string; versionId: string; versionNo: number }) {
  const t = useT();
  const { toast } = useToast();
  const label = t('Buang draf versi {v}', { v: versionNo });
  return (
    <ConfirmDialog title={t('Buang draf versi {v}?', { v: versionNo })} description={t('File draf ini dihapus. Versi yang berlaku tidak berubah.')} confirmLabel={t('Buang draf')}
      trigger={<Button variant="ghost" size="icon" className="text-danger hover:bg-danger-soft hover:text-danger" aria-label={label} title={label} data-testid="discard-draft"><Trash2 /></Button>}
      onConfirm={async () => {
        const res = await discardDraftAction(documentId, versionId);
        if (res.error) toast({ tone: 'error', title: t('Gagal'), description: res.error });
        else toast({ tone: 'success', title: t('Draf versi {v} dibuang', { v: versionNo }) });
      }} />
  );
}

// ---- review (DMS-FR-011/020) ---------------------------------------------------------------------------------------
type Reviewer = { id: string; name: string; isDefault: boolean };

/** A dialog button around one form (the trigger is a normal button with an icon and a label). */
function FormDialogButton({ label, icon, title, description, action, initial, fields, submitLabel, success, testId, variant = 'outline' }: {
  label: string; icon: React.ReactNode; title: string; description?: string; action: Parameters<typeof EntityForm>[0]['action']; initial: Record<string, unknown>;
  fields: FieldsRenderer; submitLabel: string; success: string; testId: string; variant?: 'outline' | 'primary' | 'danger';
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant={variant} data-testid={testId}>{icon} {label}</Button></DialogTrigger>
      <DialogContent title={title} description={description}>
        <EntityForm action={action} initial={initial} fields={fields} submitLabel={submitLabel} onDone={() => { setOpen(false); toast({ tone: 'success', title: success }); }} />
      </DialogContent>
    </Dialog>
  );
}

function reviewerFields(reviewers: Reviewer[]): FieldsRenderer {
  return function ReviewerFields({ errors: e, val }) {
    const t = useT();
    return (
      <Field label={t('Peninjau')} error={e.reviewerId} required hint={t('Hanya yang punya hak Kelola atas dokumen ini dan bukan pengunggah versinya.')}>
        {(p) => <Select {...p} name="reviewerId" defaultValue={val('reviewerId')}>
          <option value="">{t('Pilih…')}</option>{reviewers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </Select>}
      </Field>
    );
  };
}

export function SubmitReviewButton({ documentId, versionId, versionNo, reviewers }: { documentId: string; versionId: string; versionNo: number; reviewers: Reviewer[] }) {
  const t = useT();
  return <FormDialogButton label={t('Ajukan tinjauan')} icon={<Send />} variant="primary" testId="submit-review" title={t('Ajukan versi {v} untuk ditinjau', { v: versionNo })}
    description={t('Peninjau mendapat notifikasi. Versi yang berlaku sekarang tetap dipakai sampai versi ini disetujui.')}
    action={submitReviewAction.bind(null, documentId, versionId)} initial={{ reviewerId: reviewers.find((r) => r.isDefault)?.id ?? '' }}
    fields={reviewerFields(reviewers)} submitLabel={t('Ajukan')} success={t('Versi {v} diajukan untuk ditinjau', { v: versionNo })} />;
}

export function ReassignReviewerButton({ documentId, versionId, reviewers, currentId }: { documentId: string; versionId: string; reviewers: Reviewer[]; currentId: string | null }) {
  const t = useT();
  return <FormDialogButton label={t('Ganti peninjau')} icon={<UserRoundCog />} testId="reassign-reviewer" title={t('Ganti peninjau')}
    action={reassignReviewerAction.bind(null, documentId, versionId)} initial={{ reviewerId: currentId ?? '' }}
    fields={reviewerFields(reviewers)} submitLabel={t('Simpan')} success={t('Peninjau diganti')} />;
}

export function ApproveVersionButton({ documentId, versionId, versionNo }: { documentId: string; versionId: string; versionNo: number }) {
  const t = useT();
  const fields: FieldsRenderer = ({ errors: e, val }) => (
    <Field label={t('Catatan (opsional)')} error={e.note}>{(p) => <Textarea {...p} name="note" rows={3} defaultValue={val('note')} maxLength={500} />}</Field>
  );
  return <FormDialogButton label={t('Setujui')} icon={<Check />} variant="primary" testId="approve-version" title={t('Setujui versi {v}?', { v: versionNo })}
    description={t('Versi ini menjadi versi berlaku; versi berlaku sebelumnya menjadi Digantikan. Keputusan tidak dapat dibatalkan.')}
    action={approveVersionAction.bind(null, documentId, versionId)} initial={{}} fields={fields} submitLabel={t('Setujui')} success={t('Versi {v} disetujui dan berlaku', { v: versionNo })} />;
}

export function RejectVersionButton({ documentId, versionId, versionNo }: { documentId: string; versionId: string; versionNo: number }) {
  const t = useT();
  const fields: FieldsRenderer = ({ errors: e, val }) => (
    <Field label={t('Alasan penolakan')} error={e.reason} required hint={t('Dikirim ke pengunggah dan pengaju, dan tercatat di riwayat versi.')}>
      {(p) => <Textarea {...p} name="reason" rows={3} defaultValue={val('reason')} maxLength={500} autoFocus />}
    </Field>
  );
  return <FormDialogButton label={t('Tolak')} icon={<X />} variant="danger" testId="reject-version" title={t('Tolak versi {v}', { v: versionNo })}
    description={t('Versi yang berlaku sekarang tetap dipakai. Pengunggah dapat mengunggah versi perbaikan.')}
    action={rejectVersionAction.bind(null, documentId, versionId)} initial={{}} fields={fields} submitLabel={t('Tolak')} success={t('Versi {v} ditolak', { v: versionNo })} />;
}

export function WithdrawReviewButton({ documentId, versionId, versionNo }: { documentId: string; versionId: string; versionNo: number }) {
  const t = useT();
  const { toast } = useToast();
  return (
    <ConfirmDialog title={t('Tarik kembali pengajuan versi {v}?', { v: versionNo })} description={t('Versi kembali menjadi draf dan peninjau tidak perlu memutuskannya lagi.')} confirmLabel={t('Tarik kembali')}
      trigger={<Button variant="outline" data-testid="withdraw-review"><Undo2 /> {t('Tarik kembali')}</Button>}
      onConfirm={async () => {
        const res = await withdrawReviewAction(documentId, versionId);
        if (res.error) toast({ tone: 'error', title: t('Gagal'), description: res.error });
        else toast({ tone: 'success', title: t('Pengajuan ditarik kembali') });
      }} />
  );
}

/** DMS-FR-020: follow a document to hear when a new version takes effect. */
export function FollowButton({ documentId, following }: { documentId: string; following: boolean }) {
  const t = useT();
  const { toast } = useToast();
  const [busy, start] = useTransition();
  return (
    <Button variant="outline" loading={busy} aria-pressed={following} data-testid="follow-document"
      onClick={() => start(async () => {
        const res = await setFollowingAction(documentId, !following);
        if (res.error) toast({ tone: 'error', title: t('Gagal'), description: res.error });
        else toast({ tone: 'success', title: following ? t('Berhenti mengikuti dokumen') : t('Anda mengikuti dokumen ini') });
      })}>
      {following ? <><BellOff /> {t('Berhenti mengikuti')}</> : <><Bell /> {t('Ikuti')}</>}
    </Button>
  );
}

// ---- direct appointments (DMS-FR-012) ------------------------------------------------------------------------------
/** Names one user who may read the version in force, whatever their folder access (also for Rahasia). */
export function AppointUserButton({ documentId, candidates }: { documentId: string; candidates: { id: string; name: string }[] }) {
  const t = useT();
  const fields: FieldsRenderer = function AppointFields({ errors: e, val }) {
    return (
      <Field label={t('Pengguna')} error={e.userId} required hint={t('Pemilik dan Admin sudah melihat semua dokumen, jadi tidak perlu ditunjuk.')}>
        {(p) => <Select {...p} name="userId" defaultValue={val('userId')}>
          <option value="">{t('Pilih…')}</option>{candidates.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </Select>}
      </Field>
    );
  };
  return <FormDialogButton label={t('Tunjuk pembaca')} icon={<UserPlus />} testId="appoint-user" title={t('Tunjuk pembaca dokumen ini')}
    description={t('Orang yang ditunjuk dapat membaca versi yang berlaku, juga untuk dokumen Rahasia, tanpa akses ke foldernya.')}
    action={appointUserAction.bind(null, documentId)} initial={{}} fields={fields} submitLabel={t('Tunjuk')} success={t('Pembaca ditunjuk')} />;
}

export function RemoveAppointeeButton({ documentId, userId, name }: { documentId: string; userId: string; name: string }) {
  const t = useT();
  const { toast } = useToast();
  const label = t('Cabut penunjukan {name}', { name });
  return (
    <ConfirmDialog title={t('Cabut penunjukan {name}?', { name })} description={t('{name} tidak lagi dapat membaca dokumen ini kecuali punya akses ke foldernya.', { name })}
      confirmLabel={t('Cabut')}
      trigger={<Button variant="ghost" size="icon" className="text-danger hover:bg-danger-soft hover:text-danger" aria-label={label} title={label} data-testid="remove-appointee"><UserMinus /></Button>}
      onConfirm={async () => {
        const res = await unappointUserAction(documentId, userId);
        if (res.error) toast({ tone: 'error', title: t('Gagal'), description: res.error });
        else toast({ tone: 'success', title: t('Penunjukan dicabut') });
      }} />
  );
}
