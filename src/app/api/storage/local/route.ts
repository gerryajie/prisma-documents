import { NextResponse } from 'next/server';
import { routeTenantContext } from '@/modules/auth/context';
import { documentsRepo } from '@/modules/documents/repository';
import { keyBelongsTo, storageDriver, writeLocalObject } from '@/modules/files/storage';

/**
 * Local development/test stand-in for the Blob presigned PUT: same key rule (caller's own prefix), same size limit.
 * Disabled whenever Vercel Blob is configured.
 */
export async function PUT(request: Request) {
  if (storageDriver() !== 'local') return NextResponse.json({ error: 'not available' }, { status: 404 });
  const ctx = await routeTenantContext();
  if (!ctx) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const key = new URL(request.url).searchParams.get('key') ?? '';
  if (!keyBelongsTo(key, ctx.tenantId, ctx.userId)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const { maxBytes } = await documentsRepo().limits(ctx);
  if (Number(request.headers.get('content-length') ?? 0) > maxBytes) return NextResponse.json({ error: 'too large' }, { status: 413 });
  const body = new Uint8Array(await request.arrayBuffer());
  if (body.length === 0 || body.length > maxBytes) return NextResponse.json({ error: 'invalid size' }, { status: 413 });
  try { await writeLocalObject(key, body); } catch { return NextResponse.json({ error: 'exists' }, { status: 409 }); }
  return NextResponse.json({ pathname: key });
}
