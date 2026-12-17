import 'server-only';
import { headers } from 'next/headers';
import * as oidc from 'openid-client';
import { getDb } from '@/db/client';
import { createSession } from './service';
import { ssoSettings, type SsoSettings } from './sso-config';
import { identityFromClaims, markSsoChecked, provisionFromPcn, SsoError } from './sso-service';

/*
 * The OpenID Connect side of "Masuk dengan Akun HebatAI" (PRS-ARC-003 §3.4): authorization code flow with PKCE, state and
 * nonce, verified with openid-client. The flow values live in a short-lived httpOnly cookie between the two requests.
 */

export const SSO_FLOW_COOKIE = 'dms_sso';
export const SSO_FLOW_MAX_AGE_S = 10 * 60;

let cached: { key: string; config: Promise<oidc.Configuration> } | undefined;

/** Discovery once per process (and again if the settings change); http only for a local HebatAI. */
function configFor(s: SsoSettings): Promise<oidc.Configuration> {
  const key = `${s.issuer}|${s.clientId}|${s.clientSecret}`;
  if (cached?.key !== key) {
    const url = new URL(s.issuer);
    const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    const config = oidc.discovery(url, s.clientId, s.clientSecret, undefined, local ? { execute: [oidc.allowInsecureRequests] } : undefined);
    config.catch(() => { if (cached?.key === key) cached = undefined; }); // retry discovery on the next sign-in
    cached = { key, config };
  }
  return cached.config;
}

/**
 * This app's public address. APP_URL pins it (it must match the return address registered at HebatAI); otherwise the
 * forwarded/host header, because `next start` rewrites request.url to localhost.
 */
export async function appOrigin(): Promise<string> {
  const pinned = process.env.APP_URL?.trim().replace(/\/+$/, '');
  if (pinned) return pinned;
  const h = await headers();
  const host = h.get('x-forwarded-host')?.split(',')[0]?.trim() || h.get('host') || 'localhost';
  const proto = h.get('x-forwarded-proto')?.split(',')[0]?.trim() || (/^(localhost|127\.|\[::1\])/.test(host) ? 'http' : 'https');
  return `${proto}://${host}`;
}

export const callbackUrl = (origin: string) => `${origin}/auth/callback`;

interface Flow { v: string; s: string; n: string }
const encodeFlow = (f: Flow) => Buffer.from(JSON.stringify(f)).toString('base64url');
function decodeFlow(raw: string | undefined): Flow | null {
  if (!raw) return null;
  try {
    const f = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<Flow>;
    return typeof f.v === 'string' && typeof f.s === 'string' && typeof f.n === 'string' ? (f as Flow) : null;
  } catch { return null; }
}

function requireSettings(): SsoSettings {
  const s = ssoSettings();
  if (!s) throw new SsoError('not_configured');
  return s;
}

/** Step 1: where to send the browser at HebatAI, and the cookie that carries the PKCE verifier, state and nonce. */
export async function beginSignIn(origin: string): Promise<{ url: string; flowCookie: string }> {
  const s = requireSettings();
  const config = await configFor(s).catch(() => { throw new SsoError('unavailable'); });
  const flow: Flow = { v: oidc.randomPKCECodeVerifier(), s: oidc.randomState(), n: oidc.randomNonce() };
  const url = oidc.buildAuthorizationUrl(config, {
    redirect_uri: callbackUrl(origin), scope: 'openid email profile',
    code_challenge: await oidc.calculatePKCECodeChallenge(flow.v), code_challenge_method: 'S256', state: flow.s, nonce: flow.n,
  });
  return { url: url.href, flowCookie: encodeFlow(flow) };
}

/** Step 2: the code HebatAI sent back → verified ID token claims (signature, issuer, audience, expiry, state, nonce, PKCE). */
export async function completeSignIn(origin: string, search: string, flowCookie: string | undefined): Promise<{ claims: Record<string, unknown>; settings: SsoSettings }> {
  const s = requireSettings();
  const params = new URLSearchParams(search);
  if (params.get('error')) throw new SsoError('denied');
  const flow = decodeFlow(flowCookie);
  if (!flow || params.get('state') !== flow.s) throw new SsoError('state');
  const config = await configFor(s).catch(() => { throw new SsoError('unavailable'); });
  // The return address must be exactly the registered one, so the URL is rebuilt from this app's public address.
  const current = new URL(`${callbackUrl(origin)}?${params.toString()}`);
  try {
    const tokens = await oidc.authorizationCodeGrant(config, current, { pkceCodeVerifier: flow.v, expectedState: flow.s, expectedNonce: flow.n });
    const claims = tokens.claims();
    if (!claims) throw new SsoError('denied');
    return { claims: claims as Record<string, unknown>, settings: s };
  } catch (err) {
    if (err instanceof SsoError) throw err;
    console.error('[sso] code exchange failed', err instanceof Error ? err.message : err);
    throw new SsoError('denied');
  }
}

/** HebatAI sign-out (ends the HebatAI session too), then back to this app's login page when that address is registered. */
export function pcnLogoutUrl(origin: string): string | null {
  const s = ssoSettings();
  if (!s) return null;
  const url = new URL(`${s.issuer}/logout`);
  url.searchParams.set('client_id', s.clientId);
  url.searchParams.set('post_logout_redirect_uri', `${origin}/login`);
  return url.href;
}

/** Verified claims → this app's organisation and account (created on the first sign-in) → a new app session. */
export async function startPcnSession(claims: Record<string, unknown>, settings: SsoSettings) {
  const db = getDb();
  const signedIn = await provisionFromPcn(db, identityFromClaims(claims), settings);
  const { token, expiresAt } = await createSession(db, signedIn.userId, signedIn.tenant.id);
  await markSsoChecked(db, token);
  return { token, expiresAt, tenant: signedIn.tenant, createdTenant: signedIn.createdTenant };
}
