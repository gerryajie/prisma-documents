'use client';

import { FileUp, RotateCcw, Upload } from 'lucide-react';
import { useActionState, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/display';
import { Field, FormAlert, Input, Select, Textarea } from '@/components/ui/form';
import { useT } from '@/i18n/client';
import type { Confidentiality } from '@/modules/access/policy';
import { SuggestMetadataButton } from '@/modules/ai/components';
import type { MetadataSuggestion } from '@/modules/ai/service';
import { ACCEPTED_EXTENSIONS, extensionAllowed } from '@/modules/files/sniff';
import type { FormState } from '@/modules/shared/form-state';
import { createDocumentAction, createVersionAction, prepareUploadAction, prepareVersionUploadAction, type PrepareUploadResult } from './actions';
import { CONFIDENTIALITY, CONFIDENTIALITY_HINT, CONFIDENTIALITY_LABEL } from './schema';

type Option = { id: string; label: string };
type Uploaded = { key: string; fileName: string; size: number };
type Phase = { kind: 'idle' } | { kind: 'uploading'; fileName: string; percent: number } | { kind: 'done'; file: Uploaded } | { kind: 'error'; message: string };

const ACCEPT = ACCEPTED_EXTENSIONS.map((e) => `.${e}`).join(',');

/** Browser upload straight to storage (presigned Blob PUT, or the local route in development), with progress. */
async function sendFile(file: File, key: string, driver: 'blob' | 'local', onProgress: (p: number) => void): Promise<void> {
  if (driver === 'blob') {
    const { uploadPresigned } = await import('@vercel/blob/client');
    await uploadPresigned(key, file, { access: 'private', handleUploadUrl: '/api/upload', contentType: file.type || 'application/octet-stream',
      onUploadProgress: (e) => onProgress(e.percentage) });
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', `/api/storage/local?key=${encodeURIComponent(key)}`);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(String(xhr.status))));
    xhr.onerror = () => reject(new Error('network'));
    xhr.send(file);
  });
}

/** Upload state machine: client checks, server preparation (access, type, size, quota), then the upload itself. */
function useUpload(maxFileMb: number, prepare: (file: File) => Promise<PrepareUploadResult | string>) {
  const t = useT();
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  async function start(file: File): Promise<Uploaded | null> {
    if (!extensionAllowed(file.name)) { setPhase({ kind: 'error', message: t('Tipe file tidak didukung. Gunakan PDF, DOCX, XLSX, PPTX, TXT, CSV, PNG, atau JPG.') }); return null; }
    if (file.size > maxFileMb * 1024 * 1024) { setPhase({ kind: 'error', message: t('Ukuran file melebihi batas {mb} MB.', { mb: maxFileMb }) }); return null; }
    setPhase({ kind: 'uploading', fileName: file.name, percent: 0 });
    const prep = await prepare(file);
    if (typeof prep === 'string') { setPhase({ kind: 'error', message: prep }); return null; }
    if (!prep.ok) { setPhase({ kind: 'error', message: prep.error || t('Unggahan gagal. Coba lagi.') }); return null; }
    try {
      await sendFile(file, prep.key, prep.driver, (percent) => setPhase({ kind: 'uploading', fileName: file.name, percent }));
      const done = { key: prep.key, fileName: file.name, size: file.size };
      setPhase({ kind: 'done', file: done });
      return done;
    } catch { setPhase({ kind: 'error', message: t('Unggahan gagal. Periksa koneksi lalu coba lagi.') }); return null; }
  }
  return { phase, start, reset: () => setPhase({ kind: 'idle' }), uploaded: phase.kind === 'done' ? phase.file : null };
}

/** Drop zone with a hidden file input, progress and the uploaded file; also the hidden `key` and `fileName` fields. */
function Dropzone({ phase, maxFileMb, onFile, onReset }: { phase: Phase; maxFileMb: number; onFile: (f: File) => void; onReset: () => void }) {
  const t = useT();
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const uploaded = phase.kind === 'done' ? phase.file : null;
  return (
    <div
      onDragOver={(ev) => { ev.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
      onDrop={(ev) => { ev.preventDefault(); setDragging(false); const f = ev.dataTransfer.files[0]; if (f && phase.kind !== 'uploading') onFile(f); }}
      className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${dragging ? 'border-primary bg-primary/5' : 'border-border'}`}
      data-testid="dropzone">
      <input ref={input} type="file" accept={ACCEPT} className="sr-only" aria-label={t('Pilih file')} data-testid="file-input"
        onChange={(ev) => { const f = ev.target.files?.[0]; ev.target.value = ''; if (f) onFile(f); }} />
      {uploaded && <><input type="hidden" name="key" value={uploaded.key} /><input type="hidden" name="fileName" value={uploaded.fileName} /></>}
      {phase.kind === 'uploading' ? (
        <div className="mx-auto max-w-md space-y-2" aria-live="polite">
          <p className="text-sm font-medium">{t('Mengunggah {name}…', { name: phase.fileName })}</p>
          <Progress value={phase.percent} label={t('Progres unggahan')} />
        </div>
      ) : uploaded ? (
        <div className="flex flex-col items-center gap-2" data-testid="upload-done">
          <FileUp className="size-6 text-success" aria-hidden="true" />
          <p className="text-sm"><span className="font-medium">{uploaded.fileName}</span> <span className="text-muted">({t.num(Math.max(1, Math.round(uploaded.size / 1024)))} KB)</span></p>
          <Button type="button" variant="ghost" onClick={onReset}><RotateCcw /> {t('Ganti file')}</Button>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2">
          <Upload className="size-6 text-muted" aria-hidden="true" />
          <p className="text-sm">{t('Tarik file ke sini atau')} <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={() => input.current?.click()}>{t('pilih file')}</button></p>
          <p className="text-xs text-muted">{t('PDF, DOCX, XLSX, PPTX, TXT, CSV, PNG, atau JPG, maksimal {mb} MB.', { mb: maxFileMb })}</p>
          {phase.kind === 'error' && <p role="alert" className="text-sm text-danger">{phase.message}</p>}
        </div>
      )}
    </div>
  );
}

/** DMS-FR-007/008: choose or drop a file, it uploads with progress, then fill in the metadata and save. */
export function UploadForm({ folders, categories, defaultFolderId, maxFileMb, aiEnabled = false }: {
  folders: Option[]; categories: Option[]; defaultFolderId: string | null; maxFileMb: number; aiEnabled?: boolean;
}) {
  const t = useT();
  const formRef = useRef<HTMLFormElement>(null);
  const [folderId, setFolderId] = useState(defaultFolderId ?? folders[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [conf, setConf] = useState<Confidentiality>('internal');
  const upload = useUpload(maxFileMb, async (file) => (folderId ? prepareUploadAction(folderId, file.name, file.size) : t('Pilih folder.')));
  const [state, action, pending] = useActionState<FormState, FormData>(createDocumentAction, {});
  const e = state.fieldErrors ?? {};
  const v = (k: string) => state.values?.[k];
  const { phase, uploaded } = upload;

  async function onFile(file: File) {
    if (await upload.start(file) && !title) setTitle(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim());
  }

  /** DMS-AI-003: writes the accepted proposal into the (uncontrolled) fields; empty proposals leave a field as it is. */
  function applySuggestion(sg: MetadataSuggestion) {
    const form = formRef.current;
    if (!form) return;
    const set = (name: string, value: string | null) => {
      const el = form.elements.namedItem(name);
      if (value && (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) el.value = value;
    };
    set('title', sg.title); set('categoryId', sg.categoryId); set('tags', sg.tags); set('effectiveDate', sg.effectiveDate); set('expiryDate', sg.expiryDate); set('description', sg.description);
  }

  return (
    <form ref={formRef} action={action} className="space-y-6" noValidate key={state.values ? JSON.stringify(state.values) : ''}>
      <FormAlert message={state.error} />
      <Field label={t('Folder')} error={e.folderId} required hint={uploaded ? t('Folder dikunci setelah file terunggah. Unggah ulang untuk mengganti folder.') : undefined}>
        {(p) => <Select {...p} name="folderId" value={folderId} onChange={(ev) => setFolderId(ev.target.value)} disabled={phase.kind !== 'idle' && phase.kind !== 'error'}>
          {folders.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </Select>}
      </Field>
      {uploaded && <input type="hidden" name="folderId" value={folderId} />}
      <Dropzone phase={phase} maxFileMb={maxFileMb} onFile={(f) => void onFile(f)} onReset={upload.reset} />

      {uploaded && <>
        {aiEnabled && <SuggestMetadataButton confidential={conf === 'confidential'} onApply={applySuggestion}
          input={() => ({ key: uploaded.key, fileName: uploaded.fileName, folderId, confidentiality: conf })} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('Judul')} error={e.title} required className="sm:col-span-2">
            {(p) => <Input {...p} name="title" defaultValue={v('title') ?? title} maxLength={200} />}
          </Field>
          <Field label={t('Kategori')} error={e.categoryId} required hint={t('Menentukan awalan nomor dokumen.')}>
            {(p) => <Select {...p} name="categoryId" defaultValue={v('categoryId') ?? ''}>
              <option value="">{t('Pilih…')}</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </Select>}
          </Field>
          <Field label={t('Kerahasiaan')} error={e.confidentiality} required hint={t(CONFIDENTIALITY_HINT[conf])}>
            {(p) => <Select {...p} name="confidentiality" defaultValue={v('confidentiality') ?? conf} onChange={(ev) => setConf(ev.target.value as Confidentiality)}>
              {CONFIDENTIALITY.map((c) => <option key={c} value={c}>{t(CONFIDENTIALITY_LABEL[c])}</option>)}
            </Select>}
          </Field>
          <Field label={t('Tanggal berlaku')} error={e.effectiveDate}>{(p) => <Input {...p} type="date" name="effectiveDate" defaultValue={v('effectiveDate')} />}</Field>
          <Field label={t('Tanggal kedaluwarsa')} error={e.expiryDate} hint={t('Opsional. Pemilik dokumen diingatkan 60, 30, dan 7 hari sebelumnya.')}>
            {(p) => <Input {...p} type="date" name="expiryDate" defaultValue={v('expiryDate')} />}
          </Field>
          <Field label={t('Tag')} error={e.tags} hint={t('Pisahkan dengan koma, mis. gudang, penerimaan.')} className="sm:col-span-2">
            {(p) => <Input {...p} name="tags" defaultValue={v('tags')} />}
          </Field>
          <Field label={t('Deskripsi')} error={e.description} className="sm:col-span-2">
            {(p) => <Textarea {...p} name="description" rows={3} defaultValue={v('description')} maxLength={2000} />}
          </Field>
          <Field label={t('Catatan versi')} error={e.changeNote} className="sm:col-span-2">
            {(p) => <Input {...p} name="changeNote" defaultValue={v('changeNote')} maxLength={500} placeholder={t('mis. Versi awal')} />}
          </Field>
        </div>
        <div className="flex justify-end"><Button type="submit" loading={pending}>{t('Simpan sebagai draf')}</Button></div>
      </>}
    </form>
  );
}

/** DMS-FR-009: a new file for an existing document, with the required change note; saved as the next draft. */
export function VersionUploadForm({ documentId, nextVersionNo, maxFileMb }: { documentId: string; nextVersionNo: number; maxFileMb: number }) {
  const t = useT();
  const upload = useUpload(maxFileMb, (file) => prepareVersionUploadAction(documentId, file.name, file.size));
  const [state, action, pending] = useActionState<FormState, FormData>(createVersionAction.bind(null, documentId), {});
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-6" noValidate key={state.values ? JSON.stringify(state.values) : ''}>
      <FormAlert message={state.error} />
      <Dropzone phase={upload.phase} maxFileMb={maxFileMb} onFile={(f) => void upload.start(f)} onReset={upload.reset} />
      {upload.uploaded && <>
        <Field label={t('Catatan perubahan')} error={e.changeNote} required hint={t('Apa yang berubah dibanding versi sebelumnya. Tampil di riwayat versi.')}>
          {(p) => <Textarea {...p} name="changeNote" rows={3} defaultValue={state.values?.changeNote} maxLength={500} autoFocus />}
        </Field>
        <div className="flex justify-end"><Button type="submit" loading={pending}>{t('Simpan sebagai draf versi {v}', { v: nextVersionNo })}</Button></div>
      </>}
    </form>
  );
}
