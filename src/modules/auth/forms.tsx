'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { useT } from '@/i18n/client';
import { changePasswordAction, loginAction, registerAction, type FormState } from './actions';

function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return <p role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">{message}</p>;
}

export function LoginForm({ canRegister = true }: { canRegister?: boolean }) {
  const t = useT();
  const [state, action, pending] = useActionState<FormState, FormData>(loginAction, {});
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormError message={state.error} />
      <Field label={t('Email')} error={state.fieldErrors?.email} required>
        {(p) => <Input {...p} name="email" type="email" autoComplete="email" autoFocus defaultValue={state.values?.email} />}
      </Field>
      <Field label={t('Password')} error={state.fieldErrors?.password} required>
        {(p) => <Input {...p} name="password" type="password" autoComplete="current-password" />}
      </Field>
      <Button type="submit" size="lg" className="w-full" loading={pending}>{t('Masuk')}</Button>
      {canRegister && <p className="text-center text-sm text-muted">{t('Belum punya akun?')} <Link href="/register" className="font-medium text-primary hover:underline">{t('Daftarkan organisasi')}</Link></p>}
    </form>
  );
}

export function RegisterForm({ needsCode = false }: { needsCode?: boolean }) {
  const t = useT();
  const [state, action, pending] = useActionState<FormState, FormData>(registerAction, {});
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormError message={state.error} />
      <Field label={t('Nama organisasi')} error={e.organization} required>{(p) => <Input {...p} name="organization" autoComplete="organization" autoFocus defaultValue={state.values?.organization} />}</Field>
      <Field label={t('Nama Anda')} error={e.name} required>{(p) => <Input {...p} name="name" autoComplete="name" defaultValue={state.values?.name} />}</Field>
      <Field label={t('Email kerja')} error={e.email} required>{(p) => <Input {...p} name="email" type="email" autoComplete="email" defaultValue={state.values?.email} />}</Field>
      <Field label={t('Password')} hint={t('Minimal 10 karakter.')} error={e.password} required>{(p) => <Input {...p} name="password" type="password" autoComplete="new-password" />}</Field>
      {needsCode && <Field label={t('Kode pendaftaran')} hint={t('Kode dari tim penjualan HebatAI.')} error={e.code} required>{(p) => <Input {...p} name="code" autoComplete="off" spellCheck={false} />}</Field>}
      <Button type="submit" size="lg" className="w-full" loading={pending}>{t('Buat akun')}</Button>
      <p className="text-center text-sm text-muted">{t('Sudah punya akun?')} <Link href="/login" className="font-medium text-primary hover:underline">{t('Masuk')}</Link></p>
    </form>
  );
}

export function ChangePasswordForm() {
  const t = useT();
  const [state, action, pending] = useActionState<FormState, FormData>(changePasswordAction, {});
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormError message={state.error} />
      <Field label={t('Password saat ini')} error={e.current} required>{(p) => <Input {...p} name="current" type="password" autoComplete="current-password" autoFocus />}</Field>
      <Field label={t('Password baru')} hint={t('Minimal 10 karakter.')} error={e.next} required>{(p) => <Input {...p} name="next" type="password" autoComplete="new-password" />}</Field>
      <Field label={t('Ulangi password baru')} error={e.confirm} required>{(p) => <Input {...p} name="confirm" type="password" autoComplete="new-password" />}</Field>
      <Button type="submit" className="w-full" loading={pending}>{t('Simpan password')}</Button>
    </form>
  );
}
