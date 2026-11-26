import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ManualClock } from '@/server/adapters/clock';
import { rateLimits } from '@/server/db/schema';
import { consumeRateLimit, peekRateLimit, resetRateLimit } from '@/server/modules/auth/rate-limit';
import { connectSystem, truncateAll } from './helpers';

/** T1.7: fixed-window limiter in Postgres (schema.md rate_limits), driven by a fake clock. */
const system = connectSystem();
const rule = { limit: 3, windowSeconds: 60 };

afterAll(async () => {
  await system.close();
});

let clock: ManualClock;
let deps: { db: typeof system.db; clock: ManualClock };

beforeEach(async () => {
  await truncateAll(system.db);
  clock = new ManualClock(new Date('2026-11-26T10:00:10Z'));
  deps = { db: system.db, clock };
});

describe('consumeRateLimit', () => {
  it('allows up to the limit, then blocks with the time left in the window', async () => {
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await consumeRateLimit('k', rule, deps));
    expect(results.map((r) => [r.allowed, r.count])).toEqual([
      [true, 1],
      [true, 2],
      [true, 3],
      [false, 4],
    ]);
    // window started at 10:00:00, now 10:00:10 -> 50 s left
    expect(results[3]!.retryAfterSeconds).toBe(50);
    expect(results[0]!.remaining).toBe(2);
    expect(results[3]!.remaining).toBe(0);
  });

  it('opens again in the next window (fixed window aligned to the epoch)', async () => {
    for (let i = 0; i < 4; i++) await consumeRateLimit('k', rule, deps);
    clock.advance({ seconds: 49 });
    expect((await consumeRateLimit('k', rule, deps)).allowed).toBe(false);
    clock.advance({ seconds: 1 }); // 10:01:00
    const next = await consumeRateLimit('k', rule, deps);
    expect(next).toMatchObject({ allowed: true, count: 1 });
  });

  it('keeps keys independent', async () => {
    for (let i = 0; i < 4; i++) await consumeRateLimit('a', rule, deps);
    expect((await consumeRateLimit('b', rule, deps)).allowed).toBe(true);
  });

  it('counts concurrent hits exactly (atomic upsert)', async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () => consumeRateLimit('burst', rule, deps)),
    );
    expect(results.filter((r) => r.allowed)).toHaveLength(3);
    const rows = await system.db.select().from(rateLimits);
    expect(rows).toEqual([expect.objectContaining({ key: 'burst', count: 10 })]);
  });
});

describe('peekRateLimit', () => {
  it('reads without counting', async () => {
    expect(await peekRateLimit('k', rule, deps)).toMatchObject({ limited: false, count: 0 });
    for (let i = 0; i < 3; i++) await consumeRateLimit('k', rule, deps);
    expect(await peekRateLimit('k', rule, deps)).toMatchObject({
      limited: true,
      count: 3,
      retryAfterSeconds: 50,
    });
    expect(await peekRateLimit('k', rule, deps)).toMatchObject({ count: 3 });
  });
});

describe('resetRateLimit', () => {
  it('clears the counter of a key only', async () => {
    for (let i = 0; i < 3; i++) {
      await consumeRateLimit('k', rule, deps);
      await consumeRateLimit('other', rule, deps);
    }
    await resetRateLimit('k', deps);
    expect(await peekRateLimit('k', rule, deps)).toMatchObject({ count: 0, limited: false });
    expect(await peekRateLimit('other', rule, deps)).toMatchObject({ count: 3 });
  });
});
