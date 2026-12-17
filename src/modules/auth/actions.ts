'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { getT } from '@/i18n/server';
import { msg } from '@/i18n/translate';
import { onTenantCreated } from '@/lib/ai-gateway-hooks';
import { issuesToFieldErrors } from '@/modules/shared/form-state';
import { SESSION_COOKIE, getSession, requireSession } from './context';
import { appOrigin, pcnLogoutUrl } from './sso';
import { authMode, pcnManagedAccount, ssoEnabled } from './sso-config';
import { AuthError, authenticate, changePassword, createSession, deleteSession, registerOrganization } from './service';

export interface FormState { error?: string; fieldErrors?: Record<string, string>; values?: Record<string, string> }

/** React 19 resets forms after an action; echo back NON-sensitive fields so users don't retype them. */
function keep(form: FormData, fields: string[]): Record<string, string> {
  return Object.fromEntries(fields.map((f) => [f, String(form.get(f) ?? '')]));
}

const password = z.string().min(10, msg('Minimal 10 karakter.')).max(72, msg('Maksimal 72 karakter.'));
const registerSchema = z.object({
  organization: z.string().trim().min(2, msg('Nama organisasi wajib diisi.')).max(120),
  name: z.string().trim().min(2, msg('Nama wajib diisi.')).max(120),
  email: z.email(msg('Email tidak valid.')).max(200),
  password,
  code: z.string().trim().max(200).optional(),
});
const loginSchema = z.object({ email: z.string().trim().min(1, msg('Email wajib diisi.')), password: z.string().min(1, msg('Password wajib diisi.')) });
const changeSchema = z.object({ current: z.string().min(1, msg('Wajib diisi.')), next: password, confirm: z.string() })
  .refine((v) => v.next === v.confirm, { path: ['confirm'], message: msg('Konfirmasi password tidak sama.') });

async function fieldErrors(error: z.ZodError, values?: Record<string, string>): Promise<FormState> {
  return { fieldErrors: await issuesToFieldErrors(error), values };
}
const tr = async (message: string) => (await getT())(message);
/** PRS-ARC-003: on an SSO server people, passwords and organisations are managed at Akun HebatAI. */
const SSO_ONLY = msg('Server ini memakai Akun HebatAI. Masuk dengan Akun HebatAI.');

async function startSession(userId: string, tenantId: string) {
  const { token, expiresAt } = await createSession(getDb(), userId, tenantId);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', expires: expiresAt,
  });
}

export async function registerAction(_: FormState, form: FormData): Promise<FormState> {
  const values = keep(form, ['organization', 'name', 'email']);
  if (ssoEnabled()) return { error: await tr(SSO_ONLY), values };
  const parsed = registerSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fieldErrors(parsed.error, values);
  try {
    const { tenant, owner } = await registerOrganization(getDb(), parsed.data);
    after(() => onTenantCreated(tenant)); // after the response: sign-up never waits on (or fails because of) the Gateway
    await startSession(owner.id, tenant.id);
  } catch (err) {
    if (err instanceof AuthError) {
      if (err.code === 'email_taken') return { fieldErrors: { email: await tr(err.message) }, values };
      if (err.code === 'invalid_code') return { fieldErrors: { code: await tr(err.message) }, values };
      return { error: await tr(err.message), values };
    }
    throw err;
  }
  redirect('/dashboard');
}

export async function loginAction(_: FormState, form: FormData): Promise<FormState> {
  const values = keep(form, ['email']);
  if (authMode() === 'sso') return { error: await tr(SSO_ONLY), values };
  const parsed = loginSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fieldErrors(parsed.error, values);
  try {
    const { userId, tenantId } = await authenticate(getDb(), parsed.data.email, parsed.data.password);
    await startSession(userId, tenantId);
  } catch (err) {
    if (err instanceof AuthError) return { error: await tr(err.message), values };
    throw err;
  }
  redirect('/dashboard');
}

export async function logoutAction(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const session = token ? await getSession() : null;
  if (token) await deleteSession(getDb(), token);
  jar.delete(SESSION_COOKIE);
  // SSO: also end the Akun HebatAI session, so the next sign-in asks for the password again.
  const pcn = authMode() === 'sso' || (session && pcnManagedAccount(session)) ? pcnLogoutUrl(await appOrigin()) : null;
  redirect(pcn ?? '/login');
}

export async function changePasswordAction(_: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (pcnManagedAccount(session)) return { error: await tr(SSO_ONLY) };
  const parsed = changeSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fieldErrors(parsed.error);
  try {
    await changePassword(getDb(), session.userId, parsed.data.current, parsed.data.next, (await cookies()).get(SESSION_COOKIE)?.value);
  } catch (err) {
    if (err instanceof AuthError) return { fieldErrors: { current: await tr(err.message) } };
    throw err;
  }
  redirect('/dashboard?password=changed');
}
