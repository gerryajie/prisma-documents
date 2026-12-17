import { redirect } from 'next/navigation';
import { buttonVariants } from '@/components/ui/button';
import { getT, pageTitle } from '@/i18n/server';
import { getSession } from '@/modules/auth/context';
import { LoginForm } from '@/modules/auth/forms';
import { registrationState } from '@/modules/auth/registration';
import { authMode, isSsoError, pcnLinks, type SsoErrorReason } from '@/modules/auth/sso-config';

export const generateMetadata = pageTitle('Masuk');

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function LoginPage({ searchParams }: Props) {
  if (await getSession()) redirect('/dashboard');
  const t = await getT();
  const mode = authMode();
  const { sso } = await searchParams;
  const reason = mode !== 'local' && isSsoError(sso) ? sso : null;
  const messages: Record<SsoErrorReason, string> = {
    not_configured: t('Masuk dengan Akun HebatAI belum dikonfigurasi di server ini. Hubungi administrator.'),
    unavailable: t('Akun HebatAI sedang tidak bisa dihubungi. Coba lagi beberapa saat lagi.'),
    state: t('Sesi masuk kedaluwarsa atau tidak cocok. Silakan coba lagi.'),
    denied: t('Masuk dengan Akun HebatAI dibatalkan atau ditolak.'),
    tenant: t('Organisasi Anda tidak terdaftar di server ini.'),
    email_taken: t('Email Anda sudah dipakai pengguna lain di server ini. Hubungi administrator.'),
    inactive: t('Akun Anda di aplikasi ini dinonaktifkan. Hubungi pemilik organisasi Anda.'),
    local_only: t('Server ini tidak memakai Akun HebatAI.'),
  };
  const alert = reason && <p role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">{messages[reason]}</p>;
  const links = mode !== 'local' ? pcnLinks() : null;
  // Plain <a>: /auth/sso is a route handler that redirects to HebatAI, nothing to prefetch.
  const pcnRegister = links && <p className="text-center text-sm text-muted">{t('Belum punya akun?')} <a href={links.register} className="font-medium text-primary hover:underline">{t('Daftar di HebatAI')}</a></p>;

  if (mode === 'sso') {
    return (
      <>
        <h1 className="text-2xl font-semibold tracking-tight">{t('Selamat datang kembali')}</h1>
        <p className="mb-8 mt-1.5 text-sm text-muted">{t('Masuk ke HebatAI Documents dengan Akun HebatAI Anda.')}</p>
        <div className="space-y-4">
          {alert}
          <a href="/auth/sso" className={buttonVariants({ size: 'lg', className: 'w-full' })}>{t('Masuk dengan Akun HebatAI')}</a>
          {pcnRegister}
        </div>
      </>
    );
  }
  // hybrid: existing password accounts keep signing in here; Akun HebatAI is offered next to it and new organisations
  // register at HebatAI (approved by HebatAI), never on this page.
  const registration = mode === 'local' ? await registrationState() : { open: false };
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{t('Selamat datang kembali')}</h1>
      <p className="mb-8 mt-1.5 text-sm text-muted">{t('Masuk ke HebatAI Documents untuk melanjutkan.')}</p>
      {alert && <div className="mb-4">{alert}</div>}
      <LoginForm canRegister={registration.open} />
      {mode === 'hybrid' && (
        <div className="mt-6 space-y-4">
          <div className="flex items-center gap-3 text-xs text-muted" aria-hidden="true"><span className="h-px flex-1 bg-border" />{t('atau')}<span className="h-px flex-1 bg-border" /></div>
          <a href="/auth/sso" className={buttonVariants({ variant: 'outline', size: 'lg', className: 'w-full' })}>{t('Masuk dengan Akun HebatAI')}</a>
          {pcnRegister}
        </div>
      )}
    </>
  );
}
