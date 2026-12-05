'use client';

import { useActionState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FormAlert, Textarea } from '@/components/ui/form';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { useT } from '@/i18n/client';
import type { FormState } from '@/modules/shared/form-state';

/** Controlled dialog asking for a required reason (block, reject, cancel, close). The action reads the `reason` field. */
export function ReasonDialog({ open, onOpenChange, title, description, label, confirm, action, onDone, tone = 'danger' }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description: string; label: string; confirm: string;
  action: (s: FormState, f: FormData) => Promise<FormState>; onDone: () => void; tone?: 'danger' | 'primary';
}) {
  const t = useT();
  const [state, formAction, pending] = useActionState(action, {});
  const handled = useRef<FormState | null>(null);
  useEffect(() => { if (state.ok && handled.current !== state) { handled.current = state; onDone(); } }, [state, onDone]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={title} description={description}>
        <form action={formAction} className="space-y-4" noValidate>
          <FormAlert message={state.error} />
          <Field label={label} error={state.fieldErrors?.reason} required>{(p) => <Textarea {...p} name="reason" autoFocus defaultValue={state.values?.reason} />}</Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>{t('Batal')}</Button>
            <Button type="submit" variant={tone === 'danger' ? 'danger' : 'primary'} loading={pending}>{confirm}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
