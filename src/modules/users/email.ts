import type { Translator } from '@/i18n/translate';
import { sendEmail, type EmailContent } from '@/lib/email';

/** App name in the email header and text. */
export const APP_NAME = 'HebatAI Documents';

export interface TempPasswordMail { to: string; name: string; password: string; kind: 'created' | 'reset'; origin: string }

/** A temporary password for a new account or after a reset; the person must change it at the next sign-in. */
export function tempPasswordEmail(t: Translator, r: TempPasswordMail): EmailContent {
  return {
    to: r.to,
    brand: APP_NAME,
    subject: r.kind === 'created' ? t('Akun {app} Anda', { app: APP_NAME }) : t('Password sementara {app} Anda', { app: APP_NAME }),
    greeting: t('Halo, {name}', { name: r.name }),
    paragraphs: [
      r.kind === 'created'
        ? t('Akun {app} Anda sudah dibuat. Masuk dengan email {email} dan password sementara di bawah.', { app: APP_NAME, email: r.to })
        : t('Admin telah mereset password akun {app} Anda. Masuk dengan email {email} dan password sementara di bawah.', { app: APP_NAME, email: r.to }),
      t('Anda wajib mengganti password ini saat login pertama.'),
    ],
    code: { label: t('Password sementara'), value: r.password },
    action: { label: t('Masuk ke {app}', { app: APP_NAME }), url: `${r.origin.replace(/\/+$/, '')}/login` },
    footer: [t('Email ini dikirim otomatis oleh {app}. Jika Anda tidak mengenali email ini, hubungi admin perusahaan Anda.', { app: APP_NAME })],
  };
}

/** The address on success; null when email is off or the send failed (the screen still shows the password once). */
export async function emailTempPassword(t: Translator, r: TempPasswordMail): Promise<string | null> {
  return (await sendEmail(tempPasswordEmail(t, r))) ? r.to : null;
}
