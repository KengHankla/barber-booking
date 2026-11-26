import type { NextConfig } from 'next';
import { getEnv } from './src/lib/env';

// Fail fast: `next dev`, `next build` and `next start` stop here with a clear message
// (variable names only, never values) when the environment is invalid.
getEnv();

const nextConfig: NextConfig = {
  poweredByHeader: false,
};

export default nextConfig;
