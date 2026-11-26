import type { NextRequest } from 'next/server';
import { authRouteHandlers } from '@/server/auth/config';

/** Auth.js endpoints (login, logout, session, csrf). Login rate limit: see server/auth/route.ts. */

type Context = { params: Promise<{ nextauth: string[] }> };

export function GET(req: NextRequest, ctx: Context) {
  return authRouteHandlers().GET(req, ctx);
}

export function POST(req: NextRequest, ctx: Context) {
  return authRouteHandlers().POST(req, ctx);
}
