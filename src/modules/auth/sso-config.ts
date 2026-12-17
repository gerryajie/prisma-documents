/*
 * Sign-in with Akun HebatAI (PRS-ARC-003 §4). AUTH_MODE=local keeps this app's own email/password sign-in (default, demo
 * servers and development); AUTH_MODE=sso sends everyone to HebatAI, where accounts, passwords and plans are managed.
 */

/** This app's code at HebatAI (applications.code); the same module in another app only changes this line. */
export const PCN_APP_CODE = 'document';

/** Role in this app for people who are not the customer's owner at HebatAI (the lowest role; the owner promotes them here). */
export const PCN_MEMBER_ROLE = 'staff' as const;

/** Session re-check against HebatAI (§2.3) and how long HebatAI may be unreachable before the session ends anyway. */
export const SSO_STATUS_INTERVAL_MS = 5 * 60 * 1000;
export const SSO_STATUS_GRACE_MS = 30 * 60 * 1000;

type Env = Record<string, string | undefined>;

/**
 * local: this app's password sign-in only. sso: Akun HebatAI only. hybrid: both, for servers that already have password
 * accounts (demo servers): those keep signing in with their password, Akun HebatAI is offered next to it, and new
 * organisations register at HebatAI (approved by HebatAI) instead of on this server.
 */
export type AuthMode = 'local' | 'sso' | 'hybrid';
export const authMode = (env: Env = process.env): AuthMode => {
  const value = env.AUTH_MODE?.trim().toLowerCase();
  return value === 'sso' || value === 'hybrid' ? value : 'local';
};

/** "Masuk dengan Akun HebatAI" is offered (sso and hybrid). */
export const ssoEnabled = (env: Env = process.env): boolean => authMode(env) !== 'local';

/** The signed-in account is managed at Akun HebatAI (password, sign-out): always on sso, on hybrid only HebatAI-linked accounts. */
export const pcnManagedAccount = (session: { pcnAccountId: string | null }, env: Env = process.env): boolean => {
  const mode = authMode(env);
  return mode === 'sso' || (mode === 'hybrid' && Boolean(session.pcnAccountId));
};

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

/** HebatAI pages the app links to in SSO mode (registration with this app preselected, password change). */
export function pcnLinks(env: Env = process.env) {
  const s = ssoSettings(env);
  return s ? { register: `${s.pcnOrigin}/akun/daftar?app=${PCN_APP_CODE}`, password: `${s.pcnOrigin}/akun/password`, portal: `${s.pcnOrigin}/akun` } : null;
}

/** Why an SSO sign-in did not complete; shown on the login page (?sso=<reason>). */
export const SSO_ERRORS = ['not_configured', 'unavailable', 'state', 'denied', 'tenant', 'email_taken', 'inactive', 'local_only'] as const;
export type SsoErrorReason = (typeof SSO_ERRORS)[number];
export const isSsoError = (v: unknown): v is SsoErrorReason => typeof v === 'string' && (SSO_ERRORS as readonly string[]).includes(v);
