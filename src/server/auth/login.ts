import { eq } from 'drizzle-orm';
import type { Clock } from '@/server/adapters/clock';
import type { Database } from '@/server/db/connection';
import { users } from '@/server/db/schema';
import { getSystemDb } from '@/server/db/system';
import {
  consumeRateLimit,
  peekRateLimit,
  resetRateLimit,
  type RateLimitRule,
} from '@/server/modules/auth/rate-limit';
import { verifyAgainstDummy, verifyPassword } from './password';

/**
 * Credentials check for Auth.js (US-02, ADR-0006). Reads password_hash through the SYSTEM client
 * (app_rw has no privilege on that column).
 *
 * Rate limit: every attempt counts against `login:{ip}:{email}`; a success clears the key. Once
 * the limit is reached, even the right password is refused until the window ends. The same
 * "invalid" answer is returned for an unknown email and a wrong password, and an unknown email
 * still runs one argon2 verification so timing does not reveal accounts.
 */

export const LOGIN_RATE_LIMIT: RateLimitRule = { limit: 5, windowSeconds: 15 * 60 };

const MAX_EMAIL_LENGTH = 254;
const MAX_PASSWORD_LENGTH = 128;

export interface LoginDeps {
  db?: Database;
  clock?: Clock;
}

export type LoginResult =
  | { ok: true; userId: string }
  | { ok: false; reason: 'invalid' }
  | { ok: false; reason: 'rate_limited'; retryAfterSeconds: number };

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function loginRateLimitKey(ip: string, email: string): string {
  return `login:${ip}:${normalizeEmail(email)}`;
}

export async function authenticate(
  input: { email: string; password: string; ip: string },
  deps: LoginDeps = {},
): Promise<LoginResult> {
  const email = normalizeEmail(input.email);
  if (!email || email.length > MAX_EMAIL_LENGTH || input.password.length > MAX_PASSWORD_LENGTH) {
    return { ok: false, reason: 'invalid' };
  }

  const key = loginRateLimitKey(input.ip, email);
  const limit = await consumeRateLimit(key, LOGIN_RATE_LIMIT, deps);
  if (!limit.allowed) {
    return { ok: false, reason: 'rate_limited', retryAfterSeconds: limit.retryAfterSeconds };
  }

  const db = deps.db ?? getSystemDb();
  const [user] = await db
    .select({ id: users.id, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  const valid = user
    ? await verifyPassword(user.passwordHash, input.password)
    : await verifyAgainstDummy(input.password);
  if (!user || !valid) return { ok: false, reason: 'invalid' };

  await resetRateLimit(key, deps);
  return { ok: true, userId: user.id };
}

/** Whether the next attempt for this IP+email would be refused (used to answer HTTP 429). */
export function loginRateLimitStatus(input: { email: string; ip: string }, deps: LoginDeps = {}) {
  return peekRateLimit(loginRateLimitKey(input.ip, input.email), LOGIN_RATE_LIMIT, deps);
}
