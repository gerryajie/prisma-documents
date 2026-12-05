import type { Translator } from '@/i18n/translate';

/** "820 KB", "1,4 MB" in the reader's locale (DMS-NFR-008). */
export function formatBytes(t: Pick<Translator, 'num' | 'intl'>, bytes: number): string {
  if (bytes < 1024 * 1024) return `${t.num(Math.max(1, Math.round(bytes / 1024)))} KB`;
  return `${new Intl.NumberFormat(t.intl, { maximumFractionDigits: 1 }).format(bytes / (1024 * 1024))} MB`;
}

/** Badge tone per document status (lists, search, document page). */
export const STATUS_TONE = { draft: 'neutral', in_review: 'cyan', effective: 'success', expired: 'danger', rejected: 'warning', archived: 'neutral' } as const;

/**
 * Search snippet from `ts_headline` with matches between \u0002 and \u0003 (DMS-FR-014). Rendered as text and <mark>
 * elements, never as HTML, so document content cannot inject markup.
 */
export function Snippet({ text }: { text: string }) {
  const parts = text.split(/(\u0002[^\u0003]*\u0003)/g).filter(Boolean);
  return <>{parts.map((p, i) => (p.startsWith('\u0002') ? <mark key={i} className="rounded-sm bg-warning-soft px-0.5 text-foreground">{p.slice(1, -1)}</mark> : p))}</>;
}
