import type { NextConfig } from 'next';

/**
 * Content-Security-Policy. Next.js hydration and the pre-paint theme script are inline, so script-src keeps
 * 'unsafe-inline' (no nonce middleware in the MVP); the policy still blocks third-party scripts/frames/objects,
 * framing of the app, foreign form targets and outbound fetches (AI calls are server-side only).
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Server-only packages are bundled for the Node.js runtime only.
  serverExternalPackages: ['pg', 'bcryptjs'],
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'Content-Security-Policy', value: csp },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        // D-044: GPS attendance needs the browser location for this origin only; camera and microphone stay blocked.
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self)' },
      ],
    }];
  },
};

export default nextConfig;
