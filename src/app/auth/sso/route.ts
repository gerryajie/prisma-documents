import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { appOrigin, beginSignIn, SSO_FLOW_COOKIE, SSO_FLOW_MAX_AGE_S } from '@/modules/auth/sso';
import { authMode } from '@/modules/auth/sso-config';
import { SsoError } from '@/modules/auth/sso-service';

/** "Masuk dengan Akun PCN": off to the PCN sign-in, with PKCE/state/nonce kept in a 10-minute httpOnly cookie. */
export async function GET() {
  const origin = await appOrigin();
  if (authMode() !== 'sso') return NextResponse.redirect(`${origin}/login?sso=local_only`, 303);
  try {
    const { url, flowCookie } = await beginSignIn(origin);
    (await cookies()).set(SSO_FLOW_COOKIE, flowCookie, {
      httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/auth', maxAge: SSO_FLOW_MAX_AGE_S,
    });
    return NextResponse.redirect(url, 303);
  } catch (err) {
    const reason = err instanceof SsoError ? err.reason : 'unavailable';
    if (!(err instanceof SsoError)) console.error('[sso] start failed', err instanceof Error ? err.message : err);
    return NextResponse.redirect(`${origin}/login?sso=${reason}`, 303);
  }
}
