import { diffLines } from 'diff';
import type { VersionMetadata } from '@/db/schema';

/**
 * DMS-FR-010: what changed between two versions. Pure functions (no database), used by the compare page and later by
 * the AI change summary (DMS-AI-004).
 */

/** Each side is compared over at most this many characters, so one request stays fast. */
export const MAX_COMPARE_CHARS = 200_000;
/** At most this many rows are shown; the rest is summarised. */
export const MAX_DIFF_ROWS = 3000;

export type DiffRow =
  | { kind: 'same' | 'add' | 'del'; a: number | null; b: number | null; text: string }
  | { kind: 'skip'; count: number };

export interface TextDiff { rows: DiffRow[]; added: number; removed: number; truncated: boolean; identical: boolean }

const lines = (s: string) => { const out = s.split('\n'); if (out.at(-1) === '') out.pop(); return out; };

/**
 * Line diff with `context` unchanged lines around every change; longer unchanged runs collapse into one `skip` row.
 * Returns null when the texts are too different to diff within the time budget.
 */
export function textDiff(before: string, after: string, context = 3): TextDiff | null {
  const cut = (s: string) => s.length > MAX_COMPARE_CHARS ? s.slice(0, MAX_COMPARE_CHARS) : s;
  const a = cut(before), b = cut(after);
  let truncated = a.length < before.length || b.length < after.length;
  const changes = diffLines(`${a}\n`, `${b}\n`, { timeout: 3000 });
  if (!changes) return null;
  const all: Exclude<DiffRow, { kind: 'skip' }>[] = [];
  let la = 1, lb = 1, added = 0, removed = 0;
  for (const c of changes) {
    for (const text of lines(c.value)) {
      if (c.added) { all.push({ kind: 'add', a: null, b: lb++, text }); added++; }
      else if (c.removed) { all.push({ kind: 'del', a: la++, b: null, text }); removed++; }
      else all.push({ kind: 'same', a: la++, b: lb++, text });
    }
  }
  // Keep unchanged lines within `context` of a change.
  const keep = new Array<boolean>(all.length).fill(false);
  all.forEach((r, i) => { if (r.kind !== 'same') for (let j = Math.max(0, i - context); j <= Math.min(all.length - 1, i + context); j++) keep[j] = true; });
  const rows: DiffRow[] = [];
  for (let i = 0; i < all.length;) {
    if (keep[i]) { rows.push(all[i]!); i++; continue; }
    let n = 0; while (i < all.length && !keep[i]) { n++; i++; }
    rows.push({ kind: 'skip', count: n });
  }
  if (rows.length > MAX_DIFF_ROWS) { rows.length = MAX_DIFF_ROWS; truncated = true; }
  return { rows, added, removed, truncated, identical: added === 0 && removed === 0 };
}

export type MetadataField = keyof VersionMetadata;
export const METADATA_FIELDS: readonly MetadataField[] = ['title', 'description', 'confidentiality', 'effectiveDate', 'expiryDate', 'tags'];

const norm = (v: unknown) => (Array.isArray(v) ? [...v].sort().join(', ') : v ?? null);

/** Fields whose value differs between two metadata records, in display order. */
export function metadataChanges(before: Partial<VersionMetadata>, after: Partial<VersionMetadata>) {
  return METADATA_FIELDS.filter((f) => norm(before[f]) !== norm(after[f]))
    .map((field) => ({ field, before: before[field] ?? null, after: after[field] ?? null }));
}
