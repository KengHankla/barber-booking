import type { NextAuthOptions, Session } from 'next-auth';
import NextAuth from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';
import { getEnv } from '@/lib/env';
import { logger } from '@/lib/logger';
import { jwtCallback, sessionCallback } from './callbacks';
import { authenticate, loginRateLimitStatus } from './login';
import { clientIp } from './client-ip';
import { createAuthRouteHandlers, type AuthRouteContext } from './route';

/**
 * Auth.js (next-auth v4, stable line) with the Credentials provider and JWT sessions
 * (ADR-0006: Credentials cannot use database sessions). The JWT holds only the user id.
 */

/** JWT lifetime. A JWT cannot be revoked early, so keep it short-ish; authz is checked in DB. */
export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

/** Error code surfaced to the login page when authorize() itself detects the limit. */
export const RATE_LIMITED_ERROR = 'RATE_LIMITED';

let options: NextAuthOptions | undefined;

export function getAuthOptions(): NextAuthOptions {
  options ??= {
    secret: getEnv().AUTH_SECRET,
    session: { strategy: 'jwt', maxAge: SESSION_MAX_AGE_SECONDS },
    pages: { signIn: '/login', error: '/login' },
    providers: [
      CredentialsProvider({
        name: 'credentials',
        credentials: {
          email: { label: 'email', type: 'email' },
          password: { label: 'password', type: 'password' },
        },
        async authorize(credentials, req) {
          const email = typeof credentials?.email === 'string' ? credentials.email : '';
          const password = typeof credentials?.password === 'string' ? credentials.password : '';
          const result = await authenticate({ email, password, ip: clientIp(req.headers ?? {}) });
          if (result.ok) {
            logger.info({ userId: result.userId, event: 'auth.login' }, 'login succeeded');
            return { id: result.userId };
          }
          if (result.reason === 'rate_limited') {
            logger.warn({ event: 'auth.login_rate_limited' }, 'login rate limited');
            throw new Error(RATE_LIMITED_ERROR);
          }
          return null;
        },
      }),
    ],
    callbacks: {
      jwt: ({ token, user }) => jwtCallback({ token, user }),
      session: ({ session, token }) => sessionCallback({ session, token }) as unknown as Session,
    },
  };
  return options;
}

let routes: ReturnType<typeof createAuthRouteHandlers> | undefined;

/** GET/POST for `app/api/auth/[...nextauth]/route.ts`. */
export function authRouteHandlers() {
  routes ??= createAuthRouteHandlers({
    handler: (req, ctx: AuthRouteContext) =>
      (NextAuth(getAuthOptions()) as (r: Request, c: AuthRouteContext) => Promise<Response>)(
        req,
        ctx,
      ),
    loginStatus: (input) => loginRateLimitStatus(input),
  });
  return routes;
}
