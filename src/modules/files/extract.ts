import { unzipSync } from 'fflate';
import type { FileKind } from './sniff';

/** Extracted text is capped (DMS-NFR-006); the search vector reads the first 1 MB of it. */
export const MAX_TEXT_CHARS = 1_000_000;
/** Guard against ZIP bombs: an XML part larger than this is not decompressed. */
const MAX_PART_BYTES = 64 * 1024 * 1024;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') { const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(cp) && cp <= 0x10ffff ? String.fromCodePoint(cp) : m; }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
const stripTags = (xml: string) => decodeXml(xml.replace(/<[^>]+>/g, ''));
const tidy = (s: string) => s.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

function parts(bytes: Uint8Array, wanted: (name: string) => boolean): Record<string, string> {
  const files = unzipSync(bytes, { filter: (f) => wanted(f.name) && f.originalSize <= MAX_PART_BYTES });
  const dec = new TextDecoder('utf-8');
  return Object.fromEntries(Object.entries(files).map(([k, v]) => [k, dec.decode(v)]));
}
const byNumber = (a: string, b: string) => Number(/(\d+)\.xml$/.exec(a)?.[1] ?? 0) - Number(/(\d+)\.xml$/.exec(b)?.[1] ?? 0);

function docx(bytes: Uint8Array): string {
  const xml = parts(bytes, (n) => n === 'word/document.xml')['word/document.xml'] ?? '';
  return stripTags(xml.replace(/<w:tab\/>/g, '\t').replace(/<w:br\/>/g, '\n').replace(/<\/w:p>/g, '\n'));
}

function pptx(bytes: Uint8Array): string {
  const files = parts(bytes, (n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  return Object.keys(files).sort(byNumber).map((k) => stripTags(files[k]!.replace(/<\/a:p>/g, '\n'))).join('\n\n');
}

function xlsx(bytes: Uint8Array): string {
  const files = parts(bytes, (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const shared = [...(files['xl/sharedStrings.xml'] ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => stripTags(m[1]!));
  const sheets = Object.keys(files).filter((k) => k.startsWith('xl/worksheets/')).sort(byNumber);
  return sheets.map((k) => [...files[k]!.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((row) =>
    [...row[1]!.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map((c) => {
      const attrs = c[1] ?? '', body = c[2] ?? '';
      if (/\bt="s"/.test(attrs)) return shared[Number(/<v>(\d+)<\/v>/.exec(body)?.[1])] ?? '';
      if (/\bt="inlineStr"/.test(attrs)) return stripTags(body);
      return decodeXml(/<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? '');
    }).join('\t').replace(/\t+$/, '')).filter(Boolean).join('\n')).join('\n\n');
}

async function pdf(bytes: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const doc = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(doc, { mergePages: true });
  return text;
}

/**
 * Plain text of a file for search, comparison and AI (DMS-FR-010/014). Images have no text (no OCR in the MVP).
 * Never throws: a file whose text cannot be read is still stored, just without searchable content.
 */
export async function extractText(kind: FileKind, bytes: Uint8Array): Promise<{ content: string; truncated: boolean } | null> {
  let raw = '';
  try {
    if (kind === 'pdf') raw = await pdf(bytes);
    else if (kind === 'docx') raw = docx(bytes);
    else if (kind === 'xlsx') raw = xlsx(bytes);
    else if (kind === 'pptx') raw = pptx(bytes);
    else if (kind === 'txt' || kind === 'csv') raw = new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '');
    else return null;
  } catch { return null; }
  const content = tidy(raw.replace(/\u0000/g, '').replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f]/g, ' '));
  if (!content) return null;
  return content.length > MAX_TEXT_CHARS ? { content: content.slice(0, MAX_TEXT_CHARS), truncated: true } : { content, truncated: false };
}
