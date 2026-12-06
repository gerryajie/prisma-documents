import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import { NavigationProgress } from '@/components/layout/navigation-progress';
import { I18nProvider } from '@/i18n/client';
import { HTML_LANG } from '@/i18n/config';
import { getLocale, getT, MESSAGES } from '@/i18n/server';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: { default: 'Prisma Documents', template: '%s · Prisma Documents' },
    description: t('Prisma Documents by PT Prisma Centra Nusantara: simpan, cari, setujui, dan kendalikan versi dokumen perusahaan dengan bantuan AI.'),
    robots: { index: false, follow: false },
  };
}

export const viewport: Viewport = { themeColor: '#0b1734' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={HTML_LANG[locale]} className={inter.variable} suppressHydrationWarning>
      <head>
        {/* Apply the saved / system theme before first paint to avoid a flash (dark mode, UI standard §2). */}
        <script dangerouslySetInnerHTML={{ __html: "try{var t=localStorage.getItem('theme');if(t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}" }} />
      </head>
      <body className="min-h-dvh"><NavigationProgress /><I18nProvider locale={locale} messages={MESSAGES[locale]}>{children}</I18nProvider></body>
    </html>
  );
}
