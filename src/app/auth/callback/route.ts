import { cookies } from 'next/headers';
import { after, NextResponse } from 'next/server';
import { onTenantCreated } from '@/lib/ai-gateway-hooks';
import { SESSION_COOKIE } from '@/modules/auth/context';
import { appOrigin, completeSignIn, SSO_FLOW_COOKIE, startPcnSession } from '@/modules/auth/sso';
import { authMode } from '@/modules/auth/sso-config';
import { SsoError } from '@/modules/auth/sso-service';

/**
 * PCN sends the person back here with a one-time code. Verified claims → this app's organisation and account (created on
 * the first sign-in) → a normal app session. Any problem → the login page with the reason.
 */
export async function GET(request: Request) {
  const origin = await appOrigin();
  if (authMode() !== 'sso') return NextResponse.redirect(`${origin}/login?sso=local_only`, 303);
  const jar = await cookies();
  const flow = jar.get(SSO_FLOW_COOKIE)?.value;
  jar.set(SSO_FLOW_COOKIE, '', { path: '/auth', maxAge: 0 });
  try {
    const { claims, settings } = await completeSignIn(origin, new URL(request.url).search, flow);
    const { token, expiresAt, tenant, createdTenant } = await startPcnSession(claims, settings);
    if (createdTenant) after(() => onTenantCreated(tenant)); // AI Gateway registration, after the response
    jar.set(SESSION_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', expires: expiresAt });
    return NextResponse.redirect(`${origin}/dashboard`, 303);
  } catch (err) {
    const reason = err instanceof SsoError ? err.reason : 'unavailable';
    if (!(err instanceof SsoError)) console.error('[sso] callback failed', err instanceof Error ? err.message : err);
    return NextResponse.redirect(`${origin}/login?sso=${reason}`, 303);
  }
}
