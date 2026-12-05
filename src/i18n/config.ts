/** UI languages (CRM-D-020). Indonesian is the source language; English and Simplified Chinese are translations. */
export const LOCALES = ['id', 'en', 'zh'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'id';
export const LOCALE_COOKIE = 'dms_locale';
export const LOCALE_NAME: Record<Locale, string> = { id: 'Bahasa Indonesia', en: 'English', zh: '中文（简体）' };
export const LOCALE_SHORT: Record<Locale, string> = { id: 'ID', en: 'EN', zh: '中文' };
export const HTML_LANG: Record<Locale, string> = { id: 'id', en: 'en', zh: 'zh-CN' };
export const isLocale = (v: unknown): v is Locale => typeof v === 'string' && (LOCALES as readonly string[]).includes(v);
