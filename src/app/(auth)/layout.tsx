import { FileCheck2, Sparkles, ShieldCheck } from 'lucide-react';
import { BrandMark } from '@/components/brand/brand-mark';
import { cn } from '@/lib/utils';
import { LocaleSwitcher } from '@/i18n/client';
import { getT } from '@/i18n/server';
import { msg } from '@/i18n/translate';

const POINTS = [
  { icon: FileCheck2, title: msg('Satu versi yang berlaku'), text: msg('Folder, nomor dokumen, riwayat versi, dan persetujuan di satu tempat.') },
  { icon: Sparkles, title: msg('Dibantu AI'), text: msg('Ringkas dokumen panjang dan tanyakan isinya, dengan kutipan dari dokumen itu sendiri.') },
  { icon: ShieldCheck, title: msg('Akses terkendali'), text: msg('Hak akses per folder dan dokumen, dengan log setiap pratinjau dan unduhan.') },
];

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const t = await getT();
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-navy-700 via-navy-900 to-navy-950 px-12 py-10 text-white lg:flex lg:flex-col">
        <div className="pointer-events-none absolute -right-32 -top-32 size-[28rem] rounded-full bg-brand-500/30 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-40 -left-24 size-[26rem] rounded-full bg-cyan-400/15 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute bottom-24 right-10 size-40 rounded-full bg-ember-500/15 blur-3xl" aria-hidden="true" />
        <BrandMark inverted />
        <div className="relative mt-auto max-w-md">
          <h2 className="text-3xl font-semibold leading-tight tracking-tight">
            {t('Kelola dokumen dengan')} <span className="bg-gradient-to-r from-brand-400 via-cyan-400 to-cyan-300 bg-clip-text text-transparent">{t('lebih cerdas')}</span>{t('.')}
          </h2>
          <ul className="mt-8 space-y-5">
            {POINTS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-4">
                <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-white/[0.14] to-white/[0.04] ring-1 ring-inset ring-white/10', Icon === Sparkles ? 'text-ember-300' : 'text-cyan-300')}><Icon className="size-[18px]" aria-hidden="true" /></span>
                <span><span className="block text-sm font-medium">{t(title)}</span><span className="mt-0.5 block text-sm text-white/60">{t(text)}</span></span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative mt-10 text-xs text-white/40">© {new Date().getFullYear()} PT Prisma Centra Nusantara</p>
      </aside>
      <main className="relative flex items-center justify-center px-4 py-10 sm:px-8">
        <LocaleSwitcher className="absolute right-4 top-4" />
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden"><BrandMark /></div>
          {children}
        </div>
      </main>
    </div>
  );
}
