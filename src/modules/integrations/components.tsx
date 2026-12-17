'use client';

import { Check, Copy, KeyRound, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useActionState, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FormAlert, Input } from '@/components/ui/form';
import { ConfirmDialog, Dialog, DialogContent, DialogTrigger } from '@/components/ui/overlay';
import { useToast } from '@/components/ui/toast';
import { useT } from '@/i18n/client';
import { createTokenAction, revokeTokenAction, type TokenState } from './actions';

/** PRS-ARC-002: create a token for another HebatAI app; the value is shown once with copy-to-clipboard. */
export function NewTokenButton() {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [state, action, pending] = useActionState<TokenState, FormData>(async (prev, form) => {
    const next = await createTokenAction(prev, form);
    if (next.ok && next.token) setToken(next.token);
    return next;
  }, {});
  const close = (o: boolean) => { setOpen(o); if (!o) { setToken(null); setCopied(false); router.refresh(); } };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogTrigger asChild><Button><Plus /> {t('Token baru')}</Button></DialogTrigger>
      <DialogContent title={t('Token integrasi baru')} description={t('Tempelkan token ini di aplikasi HebatAI yang ingin dihubungkan (Pengaturan → Integrasi di sana).')}>
        {token ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm text-warning">{t('Token ini hanya ditampilkan sekali. Simpan di tempat aman; siapa pun yang memegangnya dapat mencari judul dokumen (sesuai hak akses pengguna yang mencari) dan mengirim departemen ke organisasi Anda di HebatAI Documents.')}</div>
            <div className="flex items-center gap-2">
              <code data-testid="integration-token" className="min-w-0 flex-1 break-all rounded-md border bg-surface-muted px-3 py-2.5 font-mono text-[13px] select-all">{token}</code>
              <Button type="button" variant="outline" aria-label={t('Salin token')} onClick={async () => { await navigator.clipboard.writeText(token); setCopied(true); }}>{copied ? <Check /> : <Copy />}{copied ? t('Tersalin') : t('Salin')}</Button>
            </div>
            <div className="flex justify-end"><Button type="button" onClick={() => close(false)}>{t('Selesai')}</Button></div>
          </div>
        ) : (
          <form action={action} className="space-y-4" noValidate>
            <FormAlert message={state.error} />
            <Field label={t('Nama')} error={state.fieldErrors?.name} required hint={t('Untuk mengenali token, mis. aplikasi yang memakainya.')}>{(p) => <Input {...p} name="name" defaultValue={state.values?.name ?? 'HebatAI HR'} />}</Field>
            <div className="flex justify-end"><Button type="submit" loading={pending}><KeyRound /> {t('Buat token')}</Button></div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function RevokeTokenButton({ id, name }: { id: string; name: string }) {
  const t = useT();
  const router = useRouter();
  const { toast } = useToast();
  return (
    <ConfirmDialog trigger={<Button variant="ghost" size="sm" className="text-danger hover:bg-danger-soft hover:text-danger">{t('Cabut')}</Button>}
      title={t('Cabut token {name}?', { name })} description={t('Aplikasi yang memakai token ini tidak bisa lagi mengirim data. Data yang sudah diterima tetap ada.')}
      confirmLabel={t('Cabut token')}
      onConfirm={async () => { const res = await revokeTokenAction(id); if (res.error) toast({ tone: 'error', title: t('Gagal'), description: res.error }); else { toast({ tone: 'success', title: t('Token dicabut') }); router.refresh(); } }} />
  );
}
