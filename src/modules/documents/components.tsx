'use client';

import { History, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { EditEntityButton, EntityForm, type FieldsRenderer } from '@/components/ui/entity';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { ConfirmDialog, Dialog, DialogContent, DialogTrigger } from '@/components/ui/overlay';
import { useToast } from '@/components/ui/toast';
import { useT } from '@/i18n/client';
import type { Confidentiality } from '@/modules/access/policy';
import { discardDraftAction, restoreVersionAction, updateMetadataAction } from './actions';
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
