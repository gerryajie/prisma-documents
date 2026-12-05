import { NextResponse } from 'next/server';
import { routeTenantContext } from '@/modules/auth/context';
import { documentsRepo } from '@/modules/documents/repository';
import { localObjectStream, presignedDownloadUrl, storageDriver } from '@/modules/files/storage';
import { AppError } from '@/modules/shared/policy';

/** RFC 6266 / 5987 Content-Disposition with an ASCII fallback. */
function disposition(type: 'inline' | 'attachment', fileName: string) {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

/**
 * Preview (`?mode=view`) or download of one version (DMS-FR-013): the access policy decides, the access is audited,
 * then the browser gets a presigned Blob link valid for a few minutes (production) or the file itself (local).
 */
export async function GET(request: Request, { params }: { params: Promise<{ versionId: string }> }) {
  const ctx = await routeTenantContext();
  if (!ctx) return new NextResponse('Unauthorized', { status: 401 });
  const { versionId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(versionId)) return new NextResponse('Not found', { status: 404 });
  const mode = new URL(request.url).searchParams.get('mode') === 'view' ? 'view' : 'download';
  let file;
  try { file = await documentsRepo().openVersion(ctx, versionId, mode); } catch (err) {
    if (err instanceof AppError) return new NextResponse('Not found', { status: 404 });
    throw err;
  }
  const noStore = { 'Cache-Control': 'private, no-store' };
  if (storageDriver() === 'blob') {
    return NextResponse.redirect(await presignedDownloadUrl(file.storageKey, mode === 'download'), { status: 302, headers: noStore });
  }
  const obj = await localObjectStream(file.storageKey);
  if (!obj) return new NextResponse('Not found', { status: 404 });
  const isText = file.mimeType.startsWith('text/');
  return new NextResponse(obj.stream, {
    headers: {
      ...noStore,
      'Content-Type': file.mimeType,
      'Content-Length': String(obj.size),
      'Content-Disposition': disposition(mode === 'view' ? 'inline' : 'attachment', file.fileName),
      'X-Content-Type-Options': 'nosniff',
      // Shown inside the document page's preview frame; text is sandboxed (Chrome's PDF viewer refuses sandboxed frames).
      'X-Frame-Options': 'SAMEORIGIN',
      'Content-Security-Policy': isText ? "sandbox; default-src 'none'; frame-ancestors 'self'" : "frame-ancestors 'self'",
    },
  });
}
