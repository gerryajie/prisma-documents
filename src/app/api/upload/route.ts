import { handleUploadPresigned, type HandleUploadPresignedBody } from '@vercel/blob/client';
import { NextResponse } from 'next/server';
import { routeTenantContext } from '@/modules/auth/context';
import { documentsRepo } from '@/modules/documents/repository';
import { keyBelongsTo, storageDriver, uploadDelegation } from '@/modules/files/storage';

/**
 * Vercel Blob presigned upload (DMS-Q-002): issues a PUT delegation for exactly one key under the caller's own
 * `<tenant>/<user>/` prefix, limited to the organisation's maximum file size. The key comes from `prepareUploadAction`;
 * the file is checked again (type, size, quota) when the document is created. No upload-completed callback is used,
 * so the webhook key is a placeholder: a callback request fails verification and is rejected.
 */
export async function POST(request: Request) {
  const ctx = await routeTenantContext();
  if (!ctx) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (storageDriver() !== 'blob') return NextResponse.json({ error: 'not available' }, { status: 404 });
  const body = (await request.json()) as HandleUploadPresignedBody;
  if (body.type !== 'blob.generate-presigned-url') return NextResponse.json({ error: 'unsupported' }, { status: 400 });
  try {
    const { maxBytes } = await documentsRepo().limits(ctx);
    const result = await handleUploadPresigned({
      body, request, webhookPublicKey: 'not-used',
      getSignedToken: async (pathname) => {
        if (!keyBelongsTo(pathname, ctx.tenantId, ctx.userId)) throw new Error('forbidden pathname');
        return { token: await uploadDelegation(pathname, maxBytes), urlOptions: { maximumSizeInBytes: maxBytes, allowOverwrite: false } };
      },
    });
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ error: 'upload not allowed' }, { status: 400 });
  }
}
