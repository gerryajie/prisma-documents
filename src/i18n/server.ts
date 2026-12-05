import 'server-only';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, type Locale } from './config';
import en from './messages/en';
import zh from './messages/zh';
import { createTranslator, type Messages, type Translator } from './translate';

export const MESSAGES: Record<Locale, Messages> = { id: {}, en, zh };

/** The UI language comes from the `dms_locale` cookie (set by the language switcher); default Indonesian. */
export const getLocale = cache(async (): Promise<Locale> => {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(value) ? value : DEFAULT_LOCALE;
});

/** Request-scoped translator for server components and server actions. */
export const getT = cache(async (): Promise<Translator> => {
  const locale = await getLocale();
  return createTranslator(locale, MESSAGES[locale]);
});

/** `export const generateMetadata = pageTitle('Dashboard')`: translated page title. */
export const pageTitle = (source: string) => async (): Promise<{ title: string }> => ({ title: (await getT())(source) });
