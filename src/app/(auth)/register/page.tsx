import { redirect } from 'next/navigation';
import { getT, pageTitle } from '@/i18n/server';
import { getSession } from '@/modules/auth/context';
import { RegisterForm } from '@/modules/auth/forms';

export const generateMetadata = pageTitle('Daftar');

export default async function RegisterPage() {
  if (await getSession()) redirect('/dashboard');
  const t = await getT();
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{t('Mulai dengan Prisma Documents')}</h1>
      <p className="mb-8 mt-1.5 text-sm text-muted">{t('Daftarkan organisasi Anda. Anda akan menjadi pemilik akun.')}</p>
      <RegisterForm />
    </>
  );
}
