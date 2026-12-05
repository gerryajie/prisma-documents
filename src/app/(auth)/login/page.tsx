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
  if (authMode() === 'sso') {
    const { sso } = await searchParams;
    const links = pcnLinks();
    const reason = isSsoError(sso) ? sso : null;
    const messages: Record<SsoErrorReason, string> = {
      not_configured: t('Masuk dengan Akun PCN belum dikonfigurasi di server ini. Hubungi administrator.'),
      unavailable: t('Akun PCN sedang tidak bisa dihubungi. Coba lagi beberapa saat lagi.'),
      state: t('Sesi masuk kedaluwarsa atau tidak cocok. Silakan coba lagi.'),
      denied: t('Masuk dengan Akun PCN dibatalkan atau ditolak.'),
      tenant: t('Organisasi Anda tidak terdaftar di server ini.'),
      email_taken: t('Email Anda sudah dipakai pengguna lain di server ini. Hubungi administrator.'),
      inactive: t('Akun Anda di aplikasi ini dinonaktifkan. Hubungi pemilik organisasi Anda.'),
      local_only: t('Server ini tidak memakai Akun PCN.'),
    };
    return (
      <>
        <h1 className="text-2xl font-semibold tracking-tight">{t('Selamat datang kembali')}</h1>
        <p className="mb-8 mt-1.5 text-sm text-muted">{t('Masuk ke Prisma Documents dengan Akun PCN Anda.')}</p>
        <div className="space-y-4">
          {reason && <p role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">{messages[reason]}</p>}
          {/* Plain <a>: /auth/sso is a route handler that redirects to PCN, nothing to prefetch. */}
          <a href="/auth/sso" className={buttonVariants({ size: 'lg', className: 'w-full' })}>{t('Masuk dengan Akun PCN')}</a>
          {links && <p className="text-center text-sm text-muted">{t('Belum punya akun?')} <a href={links.register} className="font-medium text-primary hover:underline">{t('Daftar di PCN')}</a></p>}
        </div>
      </>
    );
  }
  const registration = await registrationState();
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{t('Selamat datang kembali')}</h1>
      <p className="mb-8 mt-1.5 text-sm text-muted">{t('Masuk ke Prisma Documents untuk melanjutkan.')}</p>
      <LoginForm canRegister={registration.open} />
    </>
  );
}
