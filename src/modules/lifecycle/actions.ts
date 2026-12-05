'use server';

import { revalidatePath } from 'next/cache';
import { requireTenantContext } from '@/modules/auth/context';
import { domainFailure, type FormState } from '@/modules/shared/form-state';
import { lifecycleRepo } from './repository';

const uuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);
const refresh = (id: string) => { revalidatePath(`/documents/${id}`); revalidatePath('/documents'); revalidatePath('/dashboard'); revalidatePath('/trash'); };

type Op = 'archive' | 'unarchive' | 'restore' | 'purge';
async function run(op: Op, id: string): Promise<FormState> {
  const ctx = await requireTenantContext();
  if (!uuid(id)) return { error: 'invalid' };
  try { await lifecycleRepo()[op](ctx, id); } catch (err) { return domainFailure(err); }
  refresh(id);
  return { ok: true };
}

/** DMS-FR-016 archive / unarchive (Kelola). */
export async function archiveAction(id: string): Promise<FormState> { return run('archive', id); }
export async function unarchiveAction(id: string): Promise<FormState> { return run('unarchive', id); }
/** Back from the trash (document owner, admin, owner) and permanent delete (owner/admin). */
export async function restoreFromTrashAction(id: string): Promise<FormState> { return run('restore', id); }
export async function purgeAction(id: string): Promise<FormState> { return run('purge', id); }

/** To the trash; the caller goes back to the document's folder. */
export async function trashAction(id: string): Promise<FormState & { folderId?: string }> {
  const ctx = await requireTenantContext();
  if (!uuid(id)) return { error: 'invalid' };
  let folderId: string;
  try { ({ folderId } = await lifecycleRepo().trash(ctx, id)); } catch (err) { return domainFailure(err); }
  refresh(id);
  revalidatePath(`/folders/${folderId}`);
  return { ok: true, folderId };
}
