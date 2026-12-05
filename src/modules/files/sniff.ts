import { unzipSync } from 'fflate';

/**
 * DMS-FR-008: allowed file types, detected from the content (magic bytes, OOXML parts, UTF-8 text) and required to
 * match the file extension. The browser's MIME type and the extension alone are never trusted.
 */
export type FileKind = 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'txt' | 'csv' | 'png' | 'jpg';

export const MIME: Record<FileKind, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
};
const EXTENSIONS: Record<FileKind, string[]> = { pdf: ['pdf'], docx: ['docx'], xlsx: ['xlsx'], pptx: ['pptx'], txt: ['txt'], csv: ['csv'], png: ['png'], jpg: ['jpg', 'jpeg'] };
export const ACCEPTED_EXTENSIONS = Object.values(EXTENSIONS).flat();
export const kindFromMime = (mime: string): FileKind | null => (Object.entries(MIME).find(([, m]) => m === mime)?.[0] as FileKind | undefined) ?? null;

export const extensionOf = (fileName: string) => (/\.([a-z0-9]+)$/i.exec(fileName)?.[1] ?? '').toLowerCase();
export const extensionAllowed = (fileName: string) => ACCEPTED_EXTENSIONS.includes(extensionOf(fileName));

const startsWith = (b: Uint8Array, sig: number[]) => sig.every((v, i) => b[i] === v);

/** Names of the entries in a ZIP container (nothing is decompressed). Null when it is not a readable ZIP. */
export function zipEntries(bytes: Uint8Array): string[] | null {
  const names: string[] = [];
  try { unzipSync(bytes, { filter: (f) => { names.push(f.name); return false; } }); } catch { return null; }
  return names;
}

function isUtf8Text(bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, 64 * 1024);
  if (head.includes(0)) return false;
  try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); return true; } catch { return false; }
}

function detect(bytes: Uint8Array): FileKind | 'text' | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'pdf'; // %PDF-
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpg';
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    const names = zipEntries(bytes);
    if (!names?.includes('[Content_Types].xml')) return null;
    if (names.includes('word/document.xml')) return 'docx';
    if (names.includes('xl/workbook.xml')) return 'xlsx';
    if (names.includes('ppt/presentation.xml')) return 'pptx';
    return null;
  }
  return bytes.length > 0 && isUtf8Text(bytes) ? 'text' : null;
}

/** The file's kind, or null when the content is not an allowed type or does not match the extension. */
export function sniff(bytes: Uint8Array, fileName: string): FileKind | null {
  const found = detect(bytes);
  const ext = extensionOf(fileName);
  if (found === 'text') return ext === 'csv' ? 'csv' : ext === 'txt' ? 'txt' : null;
  return found && EXTENSIONS[found].includes(ext) ? found : null;
}

/** Safe storage file name: ASCII letters, digits, dot, dash and underscore; keeps the extension; at most 100 chars. */
export function safeFileName(fileName: string): string {
  const name = fileName.split(/[\\/]/).pop() ?? '';
  const ext = extensionOf(name);
  const base = (ext ? name.slice(0, -(ext.length + 1)) : name).normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 90) || 'dokumen';
  return ext ? `${base}.${ext}` : base;
}
