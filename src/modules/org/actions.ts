'use server';

import { revalidatePath } from 'next/cache';
import type { z } from 'zod';
import { requireTenantContext } from '@/modules/auth/context';
import { domainFailure, invalid, type FormState } from '@/modules/shared/form-state';
import type { TenantContext } from '@/modules/shared/policy';
import { orgRepo } from './repository';
import { categoryInput, departmentInput, settingsInput } from './schema';

/** Parse -> repository call -> revalidate; expected errors become a translated FormState. */
async function run<S extends z.ZodType>(form: FormData, schema: S, path: string, call: (ctx: TenantContext, input: z.infer<S>) => Promise<unknown>): Promise<FormState> {
  const ctx = await requireTenantContext();
  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return invalid(parsed.error, form);
  try { await call(ctx, parsed.data); } catch (err) { return domainFailure(err, form); }
  revalidatePath(path);
  return { ok: true };
}
async function remove(path: string, call: (ctx: TenantContext) => Promise<unknown>): Promise<FormState> {
  const ctx = await requireTenantContext();
  try { await call(ctx); } catch (err) { return domainFailure(err); }
  revalidatePath(path);
  return { ok: true };
}

export async function saveDepartmentAction(id: string | null, _: FormState, form: FormData) {
  return run(form, departmentInput, '/org/departments', (ctx, input) => (id ? orgRepo().updateDepartment(ctx, id, input) : orgRepo().createDepartment(ctx, input)));
}
export async function deleteDepartmentAction(id: string) { return remove('/org/departments', (ctx) => orgRepo().removeDepartment(ctx, id)); }

export async function saveCategoryAction(id: string | null, _: FormState, form: FormData) {
  return run(form, categoryInput, '/org/categories', (ctx, input) => (id ? orgRepo().updateCategory(ctx, id, input) : orgRepo().createCategory(ctx, input)));
}
export async function deleteCategoryAction(id: string) { return remove('/org/categories', (ctx) => orgRepo().removeCategory(ctx, id)); }

export async function updateSettingsAction(_: FormState, form: FormData) {
  return run(form, settingsInput, '/settings/organization', (ctx, input) => orgRepo().updateSettings(ctx, input));
}
