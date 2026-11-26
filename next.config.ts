import type { NextConfig } from 'next';
import { getEnv } from './src/lib/env';

// Fail fast: `next dev`, `next build` and `next start` stop here with a clear message
// (variable names only, never values) when the environment is invalid.
getEnv();

const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    // forbidden() -> real HTTP 403 for pages a member's role may not open (app/forbidden.tsx).
    authInterrupts: true,
  },
};

export default nextConfig;
