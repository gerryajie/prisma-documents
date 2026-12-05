import type { Locale } from './config';

/** Translations keyed by the Indonesian source text (gettext style). A missing key falls back to the source. */
export type Messages = Readonly<Record<string, string>>;
export type Vars = Record<string, string | number>;

/**
 * A source may carry a context prefix (`jamak|Perusahaan`) when one Indonesian word needs different translations
 * (Companies vs Company); Indonesian shows the text after the bar.
 */
const base = (source: string) => { const i = source.indexOf('|'); return i < 0 ? source : source.slice(i + 1); };

/** Marks an Indonesian source string for translation. Identity at runtime; `tests/i18n.test.ts` checks every marked string is translated. */
export const msg = <T extends string>(source: T): T => source;

/** Replaces `{name}` placeholders and `{n|deal|deals}` plural choices (singular when the value is 1). */
export const fill = (text: string, vars?: Vars): string =>
  vars ? text
    .replace(/\{(\w+)\|([^|{}]*)\|([^{}]*)\}/g, (m, k: string, one: string, other: string) => (k in vars ? (Number(vars[k]) === 1 ? one : other) : m))
    .replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text;

const INTL: Record<Locale, string> = { id: 'id-ID', en: 'en-US', zh: 'zh-CN' };

export interface Translator {
  (source: string, vars?: Vars): string;
  locale: Locale;
  /** BCP 47 tag for Intl APIs. */
  intl: string;
  /** IDR amount (CRM-NFR-006), locale-formatted. */
  idr: (value: number, compact?: boolean) => string;
  /** Date in Asia/Jakarta, e.g. "28 Nov 2026" / "Nov 28, 2026" / "2026年11月28日"; "—" when empty. */
  date: (value: Date | string | null | undefined) => string;
  /** Date and time in Asia/Jakarta. */
  dateTime: (value: Date | string | null | undefined) => string;
  num: (value: number) => string;
}

export function createTranslator(locale: Locale, messages: Messages): Translator {
  const intl = INTL[locale];
  const idr = new Intl.NumberFormat(intl, { style: 'currency', currency: 'IDR', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0 });
  const idrCompact = new Intl.NumberFormat(intl, { style: 'currency', currency: 'IDR', currencyDisplay: 'narrowSymbol', notation: 'compact', maximumFractionDigits: 1 });
  const dateFmt = new Intl.DateTimeFormat(intl, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' });
  const dateTimeFmt = new Intl.DateTimeFormat(intl, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
  const num = new Intl.NumberFormat(intl);
  const t = ((source: string, vars?: Vars) => fill(messages[source] ?? base(source), vars)) as Translator;
  return Object.assign(t, {
    locale, intl,
    idr: (value: number, compact = false) => (compact ? idrCompact : idr).format(value),
    date: (value: Date | string | null | undefined) => (value ? dateFmt.format(new Date(value)) : '—'),
    dateTime: (value: Date | string | null | undefined) => (value ? dateTimeFmt.format(new Date(value)) : '—'),
    num: (value: number) => num.format(value),
  });
}
