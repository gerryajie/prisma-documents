import { NextResponse, type NextRequest } from 'next/server';

const PUBLIC = ['/login', '/register'];

/**
 * Cheap edge gate: requests without a session cookie go to /login. Real validation (expiry, inactive users,
 * tenant) always happens server-side in requireSession(); this only avoids rendering protected pages.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();
  if (!request.cookies.has('dms_session')) return NextResponse.redirect(new URL('/login', request.url));
  return NextResponse.next();
}

export const config = { matcher: ['/((?!_next/|favicon.ico|.*\\.(?:svg|png|jpg|ico|webp)$).*)'] };
