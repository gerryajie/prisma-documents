'use server';

import { revalidatePath } from 'next/cache';
import { requireTenantContext } from '@/modules/auth/context';
import { authMode } from '@/modules/auth/sso-config';
import { domainFailure, invalid, type FormState } from '@/modules/shared/form-state';
import { getT } from '@/i18n/server';
import { usersRepo } from './repository';
import { departmentChangeInput, roleInput, userInput } from './schema';

/** Result carrying a one-time temporary password. It is only returned to the acting admin's browser, never logged. */
export type TempPasswordState = FormState & { tempPassword?: string; email?: string };

/** Akun HebatAI: users and passwords are managed at HebatAI, so this app neither creates users nor issues passwords. */
async function pcnManaged(): Promise<TempPasswordState | null> {
  if (authMode() !== 'sso') return null;
  const t = await getT();
  return { error: t('Pengguna dan password dikelola di Akun HebatAI.') };
}

export async function createUserAction(_: TempPasswordState, form: FormData): Promise<TempPasswordState> {
  const ctx = await requireTenantContext();
  const managed = await pcnManaged();
  if (managed) return managed;
  const parsed = userInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return invalid(parsed.error, form);
  try {
    const { user, tempPassword } = await usersRepo().create(ctx, parsed.data);
    revalidatePath('/settings/users');
    return { ok: true, tempPassword, email: user.email };
  } catch (err) { return domainFailure(err, form); }
}

export async function changeRoleAction(id: string, role: string): Promise<FormState> {
  const ctx = await requireTenantContext();
  const parsed = roleInput.safeParse({ role });
  if (!parsed.success) { const t = await getT(); return { error: t('Peran tidak valid.') }; }
  try { await usersRepo().changeRole(ctx, id, parsed.data.role); } catch (err) { return domainFailure(err); }
  revalidatePath('/settings/users');
  return { ok: true };
}

export async function changeDepartmentAction(id: string, departmentId: string): Promise<FormState> {
  const ctx = await requireTenantContext();
  const parsed = departmentChangeInput.safeParse({ departmentId });
  if (!parsed.success) { const t = await getT(); return { error: t('Departemen tidak valid.') }; }
  try { await usersRepo().changeDepartment(ctx, id, parsed.data.departmentId ?? null); } catch (err) { return domainFailure(err); }
  revalidatePath('/settings/users');
  return { ok: true };
}

export async function setActiveAction(id: string, active: boolean): Promise<FormState> {
  const ctx = await requireTenantContext();
  try { await usersRepo().setActive(ctx, id, active); } catch (err) { return domainFailure(err); }
  revalidatePath('/settings/users');
  return { ok: true };
}

export async function resetPasswordAction(id: string): Promise<TempPasswordState> {
  const ctx = await requireTenantContext();
  const managed = await pcnManaged();
  if (managed) return managed;
  try {
    const { tempPassword } = await usersRepo().resetPassword(ctx, id);
    revalidatePath('/settings/users');
    return { ok: true, tempPassword };
  } catch (err) { return domainFailure(err); }
}
