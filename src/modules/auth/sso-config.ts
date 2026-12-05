/*
 * Sign-in with Akun PCN (PRS-ARC-003 §4). AUTH_MODE=local keeps this app's own email/password sign-in (default, demo
 * servers and development); AUTH_MODE=sso sends everyone to PCN, where accounts, passwords and plans are managed.
 */

/** This app's code at PCN (applications.code); the same module in another app only changes this line. */
export const PCN_APP_CODE = 'document';

/** Role in this app for people who are not the customer's owner at PCN (the lowest role; the owner promotes them here). */
export const PCN_MEMBER_ROLE = 'staff' as const;

/** Session re-check against PCN (§2.3) and how long PCN may be unreachable before the session ends anyway. */
export const SSO_STATUS_INTERVAL_MS = 5 * 60 * 1000;
export const SSO_STATUS_GRACE_MS = 30 * 60 * 1000;

type Env = Record<string, string | undefined>;

export type AuthMode = 'local' | 'sso';
export const authMode = (env: Env = process.env): AuthMode => (env.AUTH_MODE?.trim().toLowerCase() === 'sso' ? 'sso' : 'local');

export interface SsoSettings { issuer: string; clientId: string; clientSecret: string; allowedTenant: string | null; pcnOrigin: string }

/** The SSO settings, or null when one is missing (then sign-in shows "not configured" instead of failing obscurely). */
export function ssoSettings(env: Env = process.env): SsoSettings | null {
  const issuer = env.SSO_ISSUER_URL?.trim().replace(/\/+$/, '');
  const clientId = env.SSO_CLIENT_ID?.trim();
  const clientSecret = env.SSO_CLIENT_SECRET?.trim();
  if (!issuer || !clientId || !clientSecret) return null;
  let pcnOrigin: string;
  try { pcnOrigin = new URL(issuer).origin; } catch { return null; }
  return { issuer, clientId, clientSecret, allowedTenant: env.SSO_ALLOWED_TENANT?.trim() || null, pcnOrigin };
}

/** PCN pages the app links to in SSO mode (registration with this app preselected, password change). */
export function pcnLinks(env: Env = process.env) {
  const s = ssoSettings(env);
  return s ? { register: `${s.pcnOrigin}/akun/daftar?app=${PCN_APP_CODE}`, password: `${s.pcnOrigin}/akun/password`, portal: `${s.pcnOrigin}/akun` } : null;
}

/** Why an SSO sign-in did not complete; shown on the login page (?sso=<reason>). */
export const SSO_ERRORS = ['not_configured', 'unavailable', 'state', 'denied', 'tenant', 'email_taken', 'inactive', 'local_only'] as const;
export type SsoErrorReason = (typeof SSO_ERRORS)[number];
export const isSsoError = (v: unknown): v is SsoErrorReason => typeof v === 'string' && (SSO_ERRORS as readonly string[]).includes(v);
