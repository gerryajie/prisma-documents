'use client';

import { Check, Languages } from 'lucide-react';
import { createContext, useContext, useMemo, useTransition } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/overlay';
import { cn } from '@/lib/utils';
import { setLocaleAction } from './actions';
import { LOCALE_NAME, LOCALE_SHORT, LOCALES, type Locale } from './config';
import { createTranslator, type Messages, type Translator } from './translate';

const I18nContext = createContext<Translator | null>(null);

/** Provides the translator to client components. Only the active language's messages are sent to the browser. */
export function I18nProvider({ locale, messages, children }: { locale: Locale; messages: Messages; children: React.ReactNode }) {
  const t = useMemo(() => createTranslator(locale, messages), [locale, messages]);
  return <I18nContext.Provider value={t}>{children}</I18nContext.Provider>;
}

export function useT(): Translator {
  const t = useContext(I18nContext);
  if (!t) throw new Error('useT must be used inside <I18nProvider>');
  return t;
}

/** Language switcher (ID / EN / 中文). */
export function LocaleSwitcher({ className }: { className?: string }) {
  const t = useT();
  const [pending, start] = useTransition();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={t('Bahasa: {name}', { name: LOCALE_NAME[t.locale] })} disabled={pending} data-testid="locale-switcher"
        className={cn('inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-muted transition-colors hover:bg-surface-muted hover:text-foreground disabled:opacity-60', className)}>
        <Languages className="size-4" aria-hidden="true" /> {LOCALE_SHORT[t.locale]}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="min-w-44">
        {LOCALES.map((l) => (
          <DropdownMenuItem key={l} data-locale={l} onSelect={() => start(() => setLocaleAction(l))}>
            <span lang={l === 'zh' ? 'zh-CN' : l} className="flex-1">{LOCALE_NAME[l]}</span>
            {l === t.locale && <Check className="text-primary" aria-hidden="true" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
