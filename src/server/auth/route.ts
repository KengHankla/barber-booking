import type { NextRequest } from 'next/server';
import { th } from '@/i18n/th';

/**
 * Wrapper around the Auth.js route handler (`/api/auth/[...nextauth]`).
 *
 * Auth.js v4 cannot answer a credentials login with a custom HTTP status, so a blocked
 * IP+email gets its HTTP 429 here, before Auth.js runs (US-02). The counting itself happens in
 * `authenticate()` (atomic), so parallel requests that slip past this check are still refused.
 */

export type AuthRouteContext = { params: Promise<{ nextauth?: string[] }> };
type Handler = (req: NextRequest, ctx: AuthRouteContext) => Promise<Response>;

export interface AuthRouteDeps {
  handler: Handler;
  loginStatus: (input: {
    email: string;
    ip: string;
  }) => Promise<{ limited: boolean; retryAfterSeconds: number }>;
}

export function createAuthRouteHandlers({ handler, loginStatus }: AuthRouteDeps) {
  return {
    GET: (req: NextRequest, ctx: AuthRouteContext) => handler(req, ctx),
    POST: async (req: NextRequest, ctx: AuthRouteContext) => {
      const [action, provider] = (await ctx.params).nextauth ?? [];
      if (action === 'callback' && provider === 'credentials') {
        const form = await req
          .clone()
          .formData()
          .catch(() => null);
        const email = form?.get('email');
        if (typeof email === 'string' && email) {
          const status = await loginStatus({ email, ip: clientIp(req.headers) });
          if (status.limited) return rateLimitedResponse(req, status.retryAfterSeconds);
        }
      }
      return handler(req, ctx);
    },
  };
}

function rateLimitedResponse(req: NextRequest, retryAfterSeconds: number): Response {
  const url = new URL('/login', req.nextUrl.origin);
  url.searchParams.set('error', 'RATE_LIMITED');
  url.searchParams.set('retryAfter', String(retryAfterSeconds));
  return Response.json(
    {
      code: 'RATE_LIMITED',
      message: th.errors.RATE_LIMITED,
      retryAfterSeconds,
      // next-auth/react signIn() reads the error from `url`.
      url: url.toString(),
    },
    { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } },
  );
}

type HeaderBag = Headers | Record<string, string | string[] | undefined>;

function header(headers: HeaderBag, name: string): string | undefined {
  if (headers instanceof Headers) return headers.get(name) ?? undefined;
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Client IP for rate limiting: first X-Forwarded-For hop (set by Vercel / the reverse proxy),
 * then X-Real-IP. Only trustworthy behind a proxy that overwrites these headers.
 */
export function clientIp(headers: HeaderBag): string {
  const forwarded = header(headers, 'x-forwarded-for')?.split(',')[0]?.trim();
  if (forwarded) return forwarded;
  return header(headers, 'x-real-ip')?.trim() || 'unknown';
}

/** Same-origin path to go to after login; anything else falls back to `/app`. */
export function safeCallbackPath(value: string | null | undefined, fallback = '/app'): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return fallback;
  }
  return value;
}
