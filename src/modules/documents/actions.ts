'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireTenantContext } from '@/modules/auth/context';
import { storageDriver } from '@/modules/files/storage';
import { domainFailure, invalid, type FormState } from '@/modules/shared/form-state';
import { documentsRepo } from './repository';
import { metadataInput, newDocumentInput, newVersionInput, prepareUploadInput, restoreVersionInput } from './schema';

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

const uuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);
const refresh = (documentId: string) => revalidatePath(`/documents/${documentId}`);

/** DMS-FR-009 step 1 of a new version (before the browser uploads). */
export async function prepareVersionUploadAction(documentId: string, fileName: string, size: number): Promise<PrepareUploadResult> {
  const ctx = await requireTenantContext();
  const parsed = prepareUploadInput.omit({ folderId: true }).safeParse({ fileName, size });
  if (!parsed.success || !uuid(documentId)) return { ok: false, error: 'invalid' };
  try {
    const { key, maxBytes } = await documentsRepo().prepareVersionUpload(ctx, documentId, parsed.data);
    return { ok: true, key, driver: storageDriver(), maxBytes };
  } catch (err) { return { ok: false, error: (await domainFailure(err)).error ?? '' }; }
}

/** DMS-FR-009 step 2: saves the uploaded file as the next draft version; back to the document. */
export async function createVersionAction(documentId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireTenantContext();
  const parsed = newVersionInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return invalid(parsed.error, form);
  try { await documentsRepo().createVersion(ctx, documentId, parsed.data); } catch (err) { return domainFailure(err, form); }
  refresh(documentId);
  redirect(`/documents/${documentId}?version=1`);
}

export async function restoreVersionAction(documentId: string, versionId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireTenantContext();
  const parsed = restoreVersionInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return invalid(parsed.error, form);
  try { await documentsRepo().restoreVersion(ctx, versionId, parsed.data.changeNote); } catch (err) { return domainFailure(err, form); }
  refresh(documentId);
  return { ok: true };
}

export async function discardDraftAction(documentId: string, versionId: string): Promise<FormState> {
  const ctx = await requireTenantContext();
  try { await documentsRepo().discardDraft(ctx, versionId); } catch (err) { return domainFailure(err); }
  refresh(documentId);
  return { ok: true };
}

export async function updateMetadataAction(documentId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireTenantContext();
  const parsed = metadataInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return invalid(parsed.error, form);
  try { await documentsRepo().updateMetadata(ctx, documentId, parsed.data); } catch (err) { return domainFailure(err, form); }
  refresh(documentId);
  return { ok: true };
}
