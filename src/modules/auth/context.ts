import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { getDb } from '@/db/client';
import { resolveSession, type SessionUser } from './service';
import { authMode, ssoSettings } from './sso-config';
import { ssoSessionStillValid } from './sso-service';

export const SESSION_COOKIE = 'dms_session';

/**
 * TenantContext comes ONLY from the server-side session (ADR-0002 §2), never from client input.
 * Cached per request.
 */
export const getSession = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = getDb();
  const session = await resolveSession(db, token);
  if (!session) return session;
  const mode = authMode();
  // hybrid: password accounts stay local; HebatAI-linked accounts are re-checked with HebatAI exactly like on an SSO server.
  if (mode === 'local' || (mode === 'hybrid' && !session.pcnAccountId)) return session;
  // PRS-ARC-003 §2.3: an SSO server keeps only HebatAI-linked sessions, re-checked with HebatAI at least every 5 minutes.
  const settings = ssoSettings();
  return settings && (await ssoSessionStillValid(db, token, session, settings)) ? session : null;
});

export type TenantContext = Pick<SessionUser, 'tenantId' | 'userId' | 'role'>;

export async function requireSession(): Promise<SessionUser> {
  const session = await getSession();
  if (!session) redirect('/login');
  return session;
}

/**
 * Session for the app itself: a user with a temporary password (CRM-FR-002) is sent to /change-password.
 * Enforced here, not only in the (app) layout, because server actions and parallel page renders bypass layouts.
 */
export async function requireAppSession(): Promise<SessionUser> {
  const session = await requireSession();
  if (session.mustChangePassword) redirect('/change-password');
  return session;
}

export async function requireTenantContext(): Promise<TenantContext> {
  const { tenantId, userId, role } = await requireAppSession();
  return { tenantId, userId, role };
}

/** Route handlers (uploads, downloads): the caller's context, or null when signed out or still on a temporary password. */
export async function routeTenantContext(): Promise<TenantContext | null> {
  const session = await getSession();
  if (!session || session.mustChangePassword) return null;
  return { tenantId: session.tenantId, userId: session.userId, role: session.role };
}
