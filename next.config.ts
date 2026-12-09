import type { NextConfig } from 'next';
import { getEnv } from './src/lib/env';

// Fail fast: `next dev`, `next build` and `next start` stop here with a clear message
// (variable names only, never values) when the environment is invalid.
getEnv();

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:slug/confirmed/:ref',
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
    ];
  },
  experimental: {
    // forbidden() -> real HTTP 403 for pages a member's role may not open (app/forbidden.tsx).
    authInterrupts: true,
  },
};

export default nextConfig;
