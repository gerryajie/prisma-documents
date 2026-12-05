'use client';

import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useActionState, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { FormAlert } from '@/components/ui/form';
import { ConfirmDialog, Dialog, DialogContent, DialogTrigger } from '@/components/ui/overlay';
import { useToast } from '@/components/ui/toast';
import { useT } from '@/i18n/client';
import type { FormState } from '@/modules/shared/form-state';

/**
 * Generic create/edit dialogs + delete confirmation shared by entity modules (companies, contacts, deals…).
 * `fields` renders the inputs given the current field errors and a value getter (handles React 19 form reset).
 */
export type FieldsRenderer = (args: { errors: Record<string, string>; val: (key: string) => string }) => React.ReactNode;

export function EntityForm({ action, initial, fields, submitLabel, onDone }: {
  action: (s: FormState, f: FormData) => Promise<FormState>; initial: Record<string, unknown>; fields: FieldsRenderer; submitLabel: string; onDone?: () => void;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const handled = useRef<FormState | null>(null);
  useEffect(() => { if (state.ok && handled.current !== state) { handled.current = state; onDone?.(); } }, [state, onDone]);
  const val = (k: string) => state.values?.[k] ?? (initial[k] == null ? '' : String(initial[k]));
  return (
    <form action={formAction} className="space-y-4" noValidate>
      <FormAlert message={state.error} />
      {/* Remount the fields with the echoed values after every response: React 19 resets the form after an action, and a
          <select> only keeps an echoed choice when it is mounted with it (text inputs are fine either way). */}
      <div key={state.values ? JSON.stringify(state.values) : ''} className="contents">{fields({ errors: state.fieldErrors ?? {}, val })}</div>
      <div className="flex justify-end pt-2"><Button type="submit" loading={pending}>{submitLabel}</Button></div>
    </form>
  );
}

/** Create dialog. Actions that redirect need nothing else; actions returning `{ ok }` close the dialog and toast `successMessage`. */
export function CreateEntityButton({ label, title, description, action, initial, fields, successMessage }: {
  label: string; title: string; description?: string; action: (s: FormState, f: FormData) => Promise<FormState>;
  initial: Record<string, unknown>; fields: FieldsRenderer; successMessage?: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { toast } = useToast();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Plus /> {label}</Button></DialogTrigger>
      <DialogContent title={title} description={description} wide>
        <EntityForm key={String(open)} action={action} initial={initial} fields={fields} submitLabel={t('Simpan')}
          onDone={() => { setOpen(false); if (successMessage) toast({ tone: 'success', title: successMessage }); }} />
      </DialogContent>
    </Dialog>
  );
}

export function EditEntityButton({ title, action, initial, fields, successMessage, compact }: {
  title: string; action: (s: FormState, f: FormData) => Promise<FormState>; initial: Record<string, unknown>; fields: FieldsRenderer; successMessage: string;
  /** Icon-only trigger for table rows (accessible name = title). */
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { toast } = useToast();
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{compact
        ? <Button variant="ghost" size="icon" aria-label={title}><Pencil /></Button>
        : <Button variant="outline"><Pencil /> {t('Ubah')}</Button>}</DialogTrigger>
      <DialogContent title={title} wide>
        <EntityForm action={action} initial={initial} fields={fields} submitLabel={t('Simpan perubahan')}
          onDone={() => { setOpen(false); toast({ tone: 'success', title: successMessage }); }} />
      </DialogContent>
    </Dialog>
  );
}

export function DeleteEntityButton({ title, description, action, compact, successMessage }: {
  title: string; description: string; action: () => Promise<FormState>; compact?: boolean; successMessage?: string;
}) {
  const { toast } = useToast();
  const t = useT();
  return (
    <ConfirmDialog
      trigger={compact
        ? <Button variant="ghost" size="icon" className="text-danger hover:bg-danger-soft hover:text-danger" aria-label={title}><Trash2 /></Button>
        : <Button variant="ghost" className="text-danger hover:bg-danger-soft hover:text-danger"><Trash2 /> {t('Hapus')}</Button>}
      title={title} description={description}
      onConfirm={async () => { const res = await action(); if (res?.error) toast({ tone: 'error', title: t('Tidak dapat dihapus'), description: res.error }); else if (successMessage) toast({ tone: 'success', title: successMessage }); }}
    />
  );
}
