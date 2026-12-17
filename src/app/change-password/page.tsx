import Link from 'next/link';
import { BrandMark } from '@/components/brand/brand-mark';
import { Card } from '@/components/ui/display';
import { getT, pageTitle } from '@/i18n/server';
import { requireSession } from '@/modules/auth/context';
import { ChangePasswordForm } from '@/modules/auth/forms';
import { pcnLinks, pcnManagedAccount } from '@/modules/auth/sso-config';
import { redirect } from 'next/navigation';

export const generateMetadata = pageTitle('Ganti password');

/** Standalone page: mandatory on first login (CRM-FR-002), also reachable from the user menu. */
export default async function ChangePasswordPage() {
  const session = await requireSession();
  // Akun HebatAI: the password lives at HebatAI.
  if (pcnManagedAccount(session)) redirect(pcnLinks()?.password ?? '/dashboard');
  const t = await getT();
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center"><BrandMark /></div>
        <Card className="p-6 sm:p-8">
          <h1 className="text-xl font-semibold tracking-tight">{session.mustChangePassword ? t('Buat password baru') : t('Ganti password')}</h1>
          <p className="mb-6 mt-1 text-sm text-muted">
            {session.mustChangePassword ? t('Demi keamanan, ganti password sementara Anda sebelum melanjutkan.') : t('Sesi lain akan dikeluarkan setelah password diganti.')}
          </p>
          <ChangePasswordForm />
          {!session.mustChangePassword && <p className="mt-4 text-center text-sm"><Link href="/dashboard" className="text-muted hover:text-foreground">{t('Kembali ke dashboard')}</Link></p>}
        </Card>
      </div>
    </main>
  );
}
