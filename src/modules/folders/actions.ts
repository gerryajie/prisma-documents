'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireTenantContext } from '@/modules/auth/context';
import { domainFailure, invalid, type FormState } from '@/modules/shared/form-state';
import { foldersRepo } from './repository';
import { folderInput, grantInput, moveInput } from './schema';

const refresh = () => revalidatePath('/folders', 'layout');

export async function createFolderAction(parentId: string | null, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireTenantContext();
  const parsed = folderInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return invalid(parsed.error, form);
  try { await foldersRepo().create(ctx, parentId, parsed.data); } catch (err) { return domainFailure(err, form); }
  refresh();
  return { ok: true };
}

export async function updateFolderAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireTenantContext();
  const parsed = folderInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return invalid(parsed.error, form);
  try { await foldersRepo().update(ctx, id, parsed.data); } catch (err) { return domainFailure(err, form); }
  refresh();
  return { ok: true };
}

export async function moveFolderAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireTenantContext();
  const parsed = moveInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return invalid(parsed.error, form);
  try { await foldersRepo().move(ctx, id, parsed.data.parentId ?? null); } catch (err) { return domainFailure(err, form); }
  refresh();
  return { ok: true };
}

/** Deletes an empty folder and opens its parent (or the folder list). */
export async function deleteFolderAction(id: string): Promise<FormState> {
  const ctx = await requireTenantContext();
  let parentId: string | null;
  try { ({ parentId } = await foldersRepo().remove(ctx, id)); } catch (err) { return domainFailure(err); }
  refresh();
  redirect(parentId ? `/folders/${parentId}` : '/folders');
}

export async function setGrantAction(folderId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireTenantContext();
  const parsed = grantInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return invalid(parsed.error, form);
  try { await foldersRepo().setGrant(ctx, folderId, parsed.data); } catch (err) { return domainFailure(err, form); }
  refresh();
  return { ok: true };
}

/** Level change from the grant row menu (no form). */
export async function changeGrantLevelAction(folderId: string, principal: string, level: string): Promise<FormState> {
  const fd = new FormData(); fd.set('principal', principal); fd.set('level', level);
  return setGrantAction(folderId, {}, fd);
}

export async function removeGrantAction(folderId: string, grantId: string): Promise<FormState> {
  const ctx = await requireTenantContext();
  try { await foldersRepo().removeGrant(ctx, folderId, grantId); } catch (err) { return domainFailure(err); }
  refresh();
  return { ok: true };
}
