import { and, eq, sql } from 'drizzle-orm';
import { systemClock, type Clock } from '@/server/adapters/clock';
import type { Database } from '@/server/db/connection';
import { rateLimits } from '@/server/db/schema';
import { getSystemDb } from '@/server/db/system';

/**
 * Fixed-window rate limiter on the `rate_limits` table (schema.md, SYS only, UNLOGGED).
 * Windows are aligned to the epoch: window_start = floor(now / window) * window. The counter is
 * one atomic `INSERT ... ON CONFLICT DO UPDATE ... RETURNING count`, so concurrent requests are
 * counted exactly. Known limit: up to 2x the limit can pass around a window edge (accepted).
 * Old rows are deleted by the worker `tick()` (M4).
 */

export interface RateLimitRule {
  limit: number;
  windowSeconds: number;
}

export interface RateLimitDeps {
  db?: Database;
  clock?: Clock;
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  remaining: number;
  /** Seconds until the current window ends (0 when allowed is irrelevant to the caller). */
  retryAfterSeconds: number;
}

export interface RateLimitStatus {
  limited: boolean;
  count: number;
  retryAfterSeconds: number;
}

function windowOf(now: Date, windowSeconds: number): { start: Date; retryAfterSeconds: number } {
  const windowMs = windowSeconds * 1000;
  const startMs = Math.floor(now.getTime() / windowMs) * windowMs;
  return {
    start: new Date(startMs),
    retryAfterSeconds: Math.ceil((startMs + windowMs - now.getTime()) / 1000),
  };
}

/** Counts one hit and says whether it is within the limit. */
export async function consumeRateLimit(
  key: string,
  rule: RateLimitRule,
  { db = getSystemDb(), clock = systemClock }: RateLimitDeps = {},
): Promise<RateLimitResult> {
  const { start, retryAfterSeconds } = windowOf(clock.now(), rule.windowSeconds);
  const [row] = await db
    .insert(rateLimits)
    .values({ key, windowStart: start, count: 1 })
    .onConflictDoUpdate({
      target: [rateLimits.key, rateLimits.windowStart],
      set: { count: sql`${rateLimits.count} + 1` },
    })
    .returning({ count: rateLimits.count });
  const count = row!.count;
  return {
    allowed: count <= rule.limit,
    count,
    remaining: Math.max(0, rule.limit - count),
    retryAfterSeconds,
  };
}

/** Reads the current window without counting. `limited` = the next hit would be refused. */
export async function peekRateLimit(
  key: string,
  rule: RateLimitRule,
  { db = getSystemDb(), clock = systemClock }: RateLimitDeps = {},
): Promise<RateLimitStatus> {
  const { start, retryAfterSeconds } = windowOf(clock.now(), rule.windowSeconds);
  const [row] = await db
    .select({ count: rateLimits.count })
    .from(rateLimits)
    .where(and(eq(rateLimits.key, key), eq(rateLimits.windowStart, start)));
  const count = row?.count ?? 0;
  return { limited: count >= rule.limit, count, retryAfterSeconds };
}

/** Forgets all windows of a key (e.g. after a successful login). */
export async function resetRateLimit(
  key: string,
  { db = getSystemDb() }: Pick<RateLimitDeps, 'db'> = {},
): Promise<void> {
  await db.delete(rateLimits).where(eq(rateLimits.key, key));
}
