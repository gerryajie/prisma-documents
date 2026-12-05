'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireTenantContext } from '@/modules/auth/context';
import { storageDriver } from '@/modules/files/storage';
import { domainFailure, invalid, type FormState } from '@/modules/shared/form-state';
import { documentsRepo } from './repository';
import { newDocumentInput, prepareUploadInput } from './schema';

export type PrepareUploadResult = { ok: true; key: string; driver: 'blob' | 'local'; maxBytes: number } | { ok: false; error: string };

/** Step 1 (before the browser uploads): access, type and size checks; returns the private upload key. */
export async function prepareUploadAction(folderId: string, fileName: string, size: number): Promise<PrepareUploadResult> {
  const ctx = await requireTenantContext();
  const parsed = prepareUploadInput.safeParse({ folderId, fileName, size });
  if (!parsed.success) return { ok: false, error: 'invalid' };
  try {
    const { key, maxBytes } = await documentsRepo().prepareUpload(ctx, parsed.data);
    return { ok: true, key, driver: storageDriver(), maxBytes };
  } catch (err) { return { ok: false, error: (await domainFailure(err)).error ?? '' }; }
}

/** Step 2 (after the upload): validates the stored file and creates the document; opens it. */
export async function createDocumentAction(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireTenantContext();
  const parsed = newDocumentInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return invalid(parsed.error, form);
  let id: string;
  try { ({ id } = await documentsRepo().createFromUpload(ctx, parsed.data)); } catch (err) { return domainFailure(err, form); }
  revalidatePath(`/folders/${parsed.data.folderId}`);
  redirect(`/documents/${id}?uploaded=1`);
}
