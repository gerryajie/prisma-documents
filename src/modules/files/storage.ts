import 'server-only';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { del, get, issueSignedToken, list, presignUrl, put } from '@vercel/blob';

/**
 * Private file storage (DMS-NFR-001/002, DMS-Q-002). Production uses a Vercel Blob **private** store: browsers upload
 * straight to it with a presigned PUT limited to one pathname and size, and download through a presigned GET valid
 * for a few minutes, created only after the access check. Development and tests use a local directory with the
 * same keys. Keys always start with the tenant id: `<tenant>/<uploader>/<random>/<file name>`.
 */
export type StorageDriver = 'blob' | 'local';

export function storageDriver(): StorageDriver {
  if (process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID) return 'blob';
  if (process.env.VERCEL) throw new Error('Vercel Blob is not configured (BLOB_READ_WRITE_TOKEN).');
  return 'local';
}

/** Lifetime of upload and download links. */
export const UPLOAD_LINK_MS = 15 * 60_000;
export const DOWNLOAD_LINK_MS = 5 * 60_000;

const KEY_RE = /^([0-9a-f-]{36})\/([0-9a-f-]{36})\/([0-9a-f-]{36})\/([A-Za-z0-9._-]{1,100})$/;
/** A pending upload key is only usable by the tenant and user it names. */
export function keyBelongsTo(key: string, tenantId: string, userId: string): boolean {
  const m = KEY_RE.exec(key);
  return !!m && m[1] === tenantId && m[2] === userId && !key.includes('..');
}

const localRoot = () => path.resolve(/*turbopackIgnore: true*/ process.env.LOCAL_STORAGE_DIR ?? path.join(/*turbopackIgnore: true*/ process.cwd(), '.storage'));
function localPath(key: string): string {
  if (!KEY_RE.test(key) || key.includes('..')) throw new Error('Invalid storage key');
  const full = path.resolve(localRoot(), key);
  if (!full.startsWith(localRoot() + path.sep)) throw new Error('Invalid storage key');
  return full;
}

/** Reads a whole object (uploads are at most 25 MB). Null when it does not exist or exceeds `maxBytes`. */
export async function readObject(key: string, maxBytes: number): Promise<Uint8Array | null> {
  if (storageDriver() === 'local') {
    const file = localPath(key);
    const info = await stat(/*turbopackIgnore: true*/ file).catch(() => null);
    if (!info || info.size > maxBytes) return null;
    return new Uint8Array(await readFile(/*turbopackIgnore: true*/ file));
  }
  const res = await get(key, { access: 'private', useCache: false });
  if (!res || res.statusCode !== 200 || res.blob.size > maxBytes) return null;
  return new Uint8Array(await new Response(res.stream).arrayBuffer());
}

export async function deleteObject(key: string): Promise<void> {
  if (storageDriver() === 'local') { await rm(/*turbopackIgnore: true*/ localPath(key), { force: true }); return; }
  await del(key).catch(() => undefined);
}

/** Every stored object of one tenant with its upload time (housekeeping of uploads never saved, DMS-FR-016). */
export async function listObjects(tenantId: string): Promise<{ key: string; uploadedAt: Date }[]> {
  if (!/^[0-9a-f-]{36}$/.test(tenantId)) throw new Error('Invalid tenant id');
  if (storageDriver() === 'local') {
    const dir = path.join(localRoot(), tenantId);
    const entries = await readdir(/*turbopackIgnore: true*/ dir, { recursive: true, withFileTypes: true }).catch(() => []);
    const out: { key: string; uploadedAt: Date }[] = [];
    for (const e of entries) {
      if (!e.isFile()) continue;
      const full = path.join(e.parentPath, e.name);
      const key = path.relative(localRoot(), full).split(path.sep).join('/');
      if (!KEY_RE.test(key)) continue;
      out.push({ key, uploadedAt: (await stat(/*turbopackIgnore: true*/ full)).mtime });
    }
    return out;
  }
  const out: { key: string; uploadedAt: Date }[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: `${tenantId}/`, cursor, limit: 1000 });
    for (const b of page.blobs) out.push({ key: b.pathname, uploadedAt: new Date(b.uploadedAt) });
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return out;
}

/** Local driver only: stores an uploaded body (the route has already checked the caller and the size). */
export async function writeLocalObject(key: string, body: Uint8Array): Promise<void> {
  const file = localPath(key);
  await mkdir(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
  await writeFile(/*turbopackIgnore: true*/ file, body, { flag: 'wx' }); // never overwrite an existing object
}

/** Server-side write of a whole object, either driver (demo seed, DMS-FR-023). Never overwrites an existing object. */
export async function putObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
  if (storageDriver() === 'local') { await writeLocalObject(key, body); return; }
  if (!KEY_RE.test(key) || key.includes('..')) throw new Error('Invalid storage key');
  await put(key, Buffer.from(body), { access: 'private', contentType, addRandomSuffix: false });
}

/** Local driver only: a stream of the object for the download route. */
export async function localObjectStream(key: string): Promise<{ stream: ReadableStream; size: number } | null> {
  const file = localPath(key);
  const info = await stat(/*turbopackIgnore: true*/ file).catch(() => null);
  if (!info) return null;
  return { stream: Readable.toWeb(createReadStream(/*turbopackIgnore: true*/ file)) as ReadableStream, size: info.size };
}

/** Blob driver: delegation for one presigned PUT of exactly this key, at most `maxBytes`. */
export async function uploadDelegation(key: string, maxBytes: number) {
  return issueSignedToken({ pathname: key, operations: ['put'], maximumSizeInBytes: maxBytes, validUntil: Date.now() + UPLOAD_LINK_MS });
}

/**
 * Blob driver: presigned GET of one object, valid for DOWNLOAD_LINK_MS. Blob serves objects inline;
 * `attachment` adds Blob's `download=1` so the browser saves the file instead of opening it.
 */
export async function presignedDownloadUrl(key: string, attachment = false): Promise<string> {
  const validUntil = Date.now() + DOWNLOAD_LINK_MS;
  const token = await issueSignedToken({ pathname: key, operations: ['get'], validUntil });
  const url = (await presignUrl(token, { operation: 'get', pathname: key, access: 'private', validUntil })).presignedUrl;
  return attachment ? withDownload(url) : url;
}

/** Adds Blob's `download=1` (not part of the signed payload) to a presigned object link. */
export function withDownload(url: string): string {
  const u = new URL(url);
  u.searchParams.set('download', '1');
  return u.toString();
}
