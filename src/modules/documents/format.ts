import type { Translator } from '@/i18n/translate';

/** "820 KB", "1,4 MB" in the reader's locale (DMS-NFR-008). */
export function formatBytes(t: Pick<Translator, 'num' | 'intl'>, bytes: number): string {
  if (bytes < 1024 * 1024) return `${t.num(Math.max(1, Math.round(bytes / 1024)))} KB`;
  return `${new Intl.NumberFormat(t.intl, { maximumFractionDigits: 1 }).format(bytes / (1024 * 1024))} MB`;
}
