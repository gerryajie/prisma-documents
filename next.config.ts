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
  // Previews and downloads come from the private Blob store through presigned links (DMS-FR-013); uploads go
  // straight from the browser to the Blob API with a presigned PUT (DMS-Q-002).
  "img-src 'self' data: blob: https://*.blob.vercel-storage.com",
  "frame-src 'self' https://*.blob.vercel-storage.com",
  "font-src 'self'",
  "connect-src 'self' https://vercel.com",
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
      // File responses (/api/files/...) set their own framing and CSP headers so the preview frame can show them.
      source: '/((?!api/files/).*)',
      headers: [
        { key: 'Content-Security-Policy', value: csp },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      ],
    }];
  },
};

export default nextConfig;
