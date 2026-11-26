import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ManualClock } from '@/server/adapters/clock';
import { authenticate, LOGIN_RATE_LIMIT, loginRateLimitStatus } from '@/server/auth/login';
import { rateLimits } from '@/server/db/schema';
import { signUp } from '@/server/modules/tenants/service';
import { connectSystem, truncateAll } from './helpers';

/** T1.7 / US-02: credentials check + rate limit per IP+email, with a fake clock. */
const system = connectSystem();
let clock: ManualClock;
let deps: { db: typeof system.db; clock: ManualClock };
let userId: string;

const EMAIL = 'owner@login.test';
const PASSWORD = 'correct-horse-1';
const IP = '203.0.113.7';

beforeAll(async () => {
  await truncateAll(system.db);
  const shop = await signUp(
    {
      shopName: 'Login Shop',
      ownerName: 'Owner',
      slug: 'login-shop',
      email: EMAIL,
      password: PASSWORD,
      timezone: 'Asia/Bangkok',
    },
    { db: system.db },
  );
  userId = shop.userId;
});

beforeEach(async () => {
  await system.db.delete(rateLimits);
  clock = new ManualClock(new Date('2026-11-26T10:00:00Z'));
  deps = { db: system.db, clock };
});

afterAll(async () => {
  await system.close();
});

describe('authenticate', () => {
  it('returns the user id for the right email and password (email case-insensitive)', async () => {
    const result = await authenticate(
      { email: ' Owner@Login.TEST ', password: PASSWORD, ip: IP },
      deps,
    );
    expect(result).toEqual({ ok: true, userId });
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrongPassword = await authenticate(
      { email: EMAIL, password: 'nope-nope-nope', ip: IP },
      deps,
    );
    const unknownEmail = await authenticate(
      { email: 'nobody@login.test', password: PASSWORD, ip: IP },
      deps,
    );
    expect(wrongPassword).toEqual({ ok: false, reason: 'invalid' });
    expect(unknownEmail).toEqual(wrongPassword);
  });

  it('rejects malformed input as invalid without throwing', async () => {
    expect(await authenticate({ email: 'x'.repeat(500), password: '', ip: IP }, deps)).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it(`after ${LOGIN_RATE_LIMIT.limit} failures in the window, refuses even the right password`, async () => {
    expect(LOGIN_RATE_LIMIT).toEqual({ limit: 5, windowSeconds: 15 * 60 });
    for (let i = 0; i < LOGIN_RATE_LIMIT.limit; i++) {
      await authenticate({ email: EMAIL, password: `wrong-${i}-password`, ip: IP }, deps);
    }
    expect(await loginRateLimitStatus({ email: EMAIL, ip: IP }, deps)).toMatchObject({
      limited: true,
      retryAfterSeconds: 15 * 60,
    });
    const blocked = await authenticate({ email: EMAIL, password: PASSWORD, ip: IP }, deps);
    expect(blocked).toEqual({ ok: false, reason: 'rate_limited', retryAfterSeconds: 15 * 60 });
  });

  it('opens again when the window ends', async () => {
    for (let i = 0; i < LOGIN_RATE_LIMIT.limit + 1; i++) {
      await authenticate({ email: EMAIL, password: 'wrong-password-x', ip: IP }, deps);
    }
    clock.advance({ minutes: 15 });
    expect(await authenticate({ email: EMAIL, password: PASSWORD, ip: IP }, deps)).toEqual({
      ok: true,
      userId,
    });
  });

  it('limits per IP+email: another IP or another email is not blocked', async () => {
    for (let i = 0; i < LOGIN_RATE_LIMIT.limit; i++) {
      await authenticate({ email: EMAIL, password: 'wrong-password-x', ip: IP }, deps);
    }
    expect(
      await authenticate({ email: EMAIL, password: PASSWORD, ip: '198.51.100.1' }, deps),
    ).toMatchObject({ ok: true });
    expect(await loginRateLimitStatus({ email: 'other@login.test', ip: IP }, deps)).toMatchObject({
      limited: false,
    });
  });

  it('a successful login clears earlier failures', async () => {
    for (let i = 0; i < LOGIN_RATE_LIMIT.limit - 1; i++) {
      await authenticate({ email: EMAIL, password: 'wrong-password-x', ip: IP }, deps);
    }
    await authenticate({ email: EMAIL, password: PASSWORD, ip: IP }, deps);
    expect(await loginRateLimitStatus({ email: EMAIL, ip: IP }, deps)).toMatchObject({
      limited: false,
      count: 0,
    });
  });
});
