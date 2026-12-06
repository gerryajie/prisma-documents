'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { msg } from '@/i18n/translate';
import { requireTenantContext } from '@/modules/auth/context';
import { domainFailure, invalid, type FormState } from '@/modules/shared/form-state';
import { tokensRepo } from './repository';

const createInput = z.object({ name: z.string().trim().min(2, msg('Nama minimal 2 karakter.')).max(80) });

export type TokenState = FormState & { token?: string };

/** The raw token is returned to the owner's browser exactly once (never stored or logged). */
export async function createTokenAction(_: TokenState, form: FormData): Promise<TokenState> {
  const ctx = await requireTenantContext();
  const parsed = createInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return invalid(parsed.error, form);
  let token: string;
  try { token = await tokensRepo().create(ctx, parsed.data.name); } catch (err) { return domainFailure(err, form); }
  revalidatePath('/settings/integrations');
  return { ok: true, token };
}

export async function revokeTokenAction(id: string): Promise<FormState> {
  const ctx = await requireTenantContext();
  try { await tokensRepo().revoke(ctx, id); } catch (err) { return domainFailure(err); }
  revalidatePath('/settings/integrations');
  return { ok: true };
}
