import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getT, pageTitle } from '@/i18n/server';
import { getSession } from '@/modules/auth/context';
import { RegisterForm } from '@/modules/auth/forms';
import { registrationState } from '@/modules/auth/registration';
import { pcnLinks, ssoEnabled } from '@/modules/auth/sso-config';

export const generateMetadata = pageTitle('Daftar');

export default async function RegisterPage() {
  if (await getSession()) redirect('/dashboard');
  // Akun HebatAI: organisations register at HebatAI (approved by HebatAI), not here.
  if (ssoEnabled()) redirect(pcnLinks()?.register ?? '/login?sso=not_configured');
  const [t, registration] = await Promise.all([getT(), registrationState()]);
  if (!registration.open) return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{t('Pendaftaran ditutup')}</h1>
      <p className="mb-8 mt-1.5 text-sm text-muted">{t('Organisasi baru tidak bisa didaftarkan di sini. Minta admin organisasi Anda membuatkan akun.')}</p>
      <Link href="/login" className="text-sm font-medium text-primary hover:underline">{t('Kembali ke halaman masuk')}</Link>
    </>
  );
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{t('Mulai dengan HebatAI Documents')}</h1>
      <p className="mb-8 mt-1.5 text-sm text-muted">{t('Daftarkan organisasi Anda. Anda akan menjadi pemilik akun.')}</p>
      <RegisterForm needsCode={registration.needsCode} />
    </>
  );
}
