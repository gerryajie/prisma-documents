import { redirect } from 'next/navigation';
import { getT, pageTitle } from '@/i18n/server';
import { getSession } from '@/modules/auth/context';
import { LoginForm } from '@/modules/auth/forms';
import { registrationState } from '@/modules/auth/registration';

export const generateMetadata = pageTitle('Masuk');

export default async function LoginPage() {
  if (await getSession()) redirect('/dashboard');
  const [t, registration] = await Promise.all([getT(), registrationState()]);
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{t('Selamat datang kembali')}</h1>
      <p className="mb-8 mt-1.5 text-sm text-muted">{t('Masuk ke Prisma Documents untuk melanjutkan.')}</p>
      <LoginForm canRegister={registration.open} />
    </>
  );
}
