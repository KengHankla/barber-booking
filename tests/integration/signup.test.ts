import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { AppError, isAppError } from '@/lib/errors';
import { memberships, tenants, users } from '@/server/db/schema';
import { ManualClock } from '@/server/adapters/clock';
import { UNKNOWN_IP } from '@/server/auth/client-ip';
import {
  checkSlugAvailability,
  SIGNUP_IP_RATE_LIMIT,
  signUp,
} from '@/server/modules/tenants/service';
import { connectSystem, truncateAll } from './helpers';

/** T1.6 / US-01: shop signup through the system client in one transaction. */
const system = connectSystem();
const deps = { db: system.db };

afterAll(async () => {
  await system.close();
});

beforeEach(async () => {
  await truncateAll(system.db);
});

const input = (overrides: Record<string, unknown> = {}) => ({
  shopName: 'ร้านสวยใจ',
  ownerName: 'สมใจ',
  slug: 'suaijai',
  email: 'owner@suaijai.test',
  password: 'correct-horse-1',
  timezone: 'Asia/Bangkok',
  ...overrides,
});

const counts = async () => {
  const [row] = await system.db.execute<{ t: number; u: number; m: number }>(sql`
    select (select count(*)::int from tenants) as t,
           (select count(*)::int from users) as u,
           (select count(*)::int from memberships) as m`);
  return row;
};

async function expectAppError(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.catch((e: unknown) => e);
  if (!isAppError(error)) throw new Error(`expected AppError, got ${String(error)}`);
  return error;
}

describe('signUp (US-01)', () => {
  it('creates the shop, the owner account (argon2id) and an owner membership', async () => {
    const result = await signUp(input({ email: 'Owner@SuaiJai.test' }), deps);

    const [tenant] = await system.db.select().from(tenants).where(eq(tenants.id, result.tenantId));
    expect(tenant).toMatchObject({ slug: 'suaijai', name: 'ร้านสวยใจ', timezone: 'Asia/Bangkok' });

    const [user] = await system.db.select().from(users).where(eq(users.id, result.userId));
    expect(user).toMatchObject({ email: 'owner@suaijai.test', name: 'สมใจ' });
    expect(user!.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user!.passwordHash).not.toContain('correct-horse-1');

    const rows = await system.db.select().from(memberships);
    expect(rows).toEqual([
      expect.objectContaining({ tenantId: result.tenantId, userId: result.userId, role: 'owner' }),
    ]);
    expect(result.slug).toBe('suaijai');
  });

  it('rejects a duplicate slug, ignoring case, and leaves no rows behind', async () => {
    await signUp(input(), deps);
    const before = await counts();

    const error = await expectAppError(
      signUp(input({ slug: 'SuaiJai', email: 'other@suaijai.test' }), deps),
    );
    expect(error.code).toBe('CONFLICT');
    expect(error.fields?.slug).toBe('ลิงก์นี้มีคนใช้แล้ว ลอง suaijai-2');
    expect(await counts()).toEqual(before);
    const leftover = await system.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, 'other@suaijai.test'));
    expect(leftover).toEqual([]);
  });

  it('rolls back the tenant when the user insert fails (email already registered)', async () => {
    await signUp(input(), deps);
    const before = await counts();

    const error = await expectAppError(signUp(input({ slug: 'another-shop' }), deps));
    expect(error.code).toBe('CONFLICT');
    expect(error.fields?.email).toBeDefined();
    expect(await counts()).toEqual(before);
    const orphan = await system.db
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.slug, 'another-shop'));
    expect(orphan).toEqual([]);
  });

  it.each(['admin', 'API', 'login'])('rejects reserved slug %s', async (slug) => {
    const error = await expectAppError(signUp(input({ slug }), deps));
    expect(error.code).toBe('VALIDATION');
    expect(error.fields?.slug).toBe('ลิงก์นี้ไม่สามารถใช้ได้');
    expect(await counts()).toEqual({ t: 0, u: 0, m: 0 });
  });

  it('returns field errors for invalid input and writes nothing', async () => {
    const error = await expectAppError(
      signUp(input({ password: 'short', timezone: 'Mars/Base', email: 'x' }), deps),
    );
    expect(error.code).toBe('VALIDATION');
    expect(Object.keys(error.fields ?? {}).sort()).toEqual(['email', 'password', 'timezone']);
    expect(await counts()).toEqual({ t: 0, u: 0, m: 0 });
  });

  it('two concurrent signups with the same slug: exactly one succeeds', async () => {
    const results = await Promise.allSettled([
      signUp(input({ email: 'first@race.test', slug: 'race-shop' }), deps),
      signUp(input({ email: 'second@race.test', slug: 'RACE-SHOP' }), deps),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(isAppError(rejected[0]!.reason, 'CONFLICT')).toBe(true);

    expect(await counts()).toEqual({ t: 1, u: 1, m: 1 });
  });
});

describe('checkSlugAvailability', () => {
  it('reports taken (with a suggestion), reserved, invalid and free slugs', async () => {
    await signUp(input(), deps);
    expect(await checkSlugAvailability('SUAIJAI', deps)).toEqual({
      available: false,
      reason: 'taken',
      message: 'ลิงก์นี้มีคนใช้แล้ว ลอง suaijai-2',
    });
    expect(await checkSlugAvailability('admin', deps)).toMatchObject({
      available: false,
      reason: 'invalid',
      message: 'ลิงก์นี้ไม่สามารถใช้ได้',
    });
    expect(await checkSlugAvailability('a', deps)).toMatchObject({
      available: false,
      reason: 'invalid',
    });
    expect(await checkSlugAvailability('new-shop', deps)).toEqual({ available: true });
  });
});

describe('signUp rate limit per IP', () => {
  const IP = '203.0.113.20';
  const nth = (i: number, extra: Record<string, unknown> = {}) =>
    input({ slug: `limit-shop-${i}`, email: `owner${i}@limit.test`, ...extra });

  it(`allows ${SIGNUP_IP_RATE_LIMIT.limit} signups per IP per hour, then RATE_LIMITED until the window ends`, async () => {
    expect(SIGNUP_IP_RATE_LIMIT).toEqual({ limit: 5, windowSeconds: 3600 });
    const clock = new ManualClock(new Date('2026-11-26T10:00:00Z'));
    const withIp = { ...deps, ip: IP, clock };
    for (let i = 0; i < SIGNUP_IP_RATE_LIMIT.limit; i++) await signUp(nth(i), withIp);

    const error = await expectAppError(signUp(nth(99), withIp));
    expect(error.code).toBe('RATE_LIMITED');
    expect((await counts())!.t).toBe(SIGNUP_IP_RATE_LIMIT.limit);

    // another IP is not affected
    await signUp(nth(100), { ...deps, ip: '198.51.100.20', clock });
    clock.advance({ hours: 1 });
    await signUp(nth(101), withIp);
  });

  it('invalid input does not use up the quota', async () => {
    const clock = new ManualClock(new Date('2026-11-26T10:00:00Z'));
    const withIp = { ...deps, ip: IP, clock };
    for (let i = 0; i < 10; i++) {
      expect((await expectAppError(signUp(nth(i, { password: 'short' }), withIp))).code).toBe(
        'VALIDATION',
      );
    }
    await signUp(nth(0), withIp);
  });

  it('unknown IP (TRUST_PROXY=none) is not limited as one shared bucket', async () => {
    const clock = new ManualClock(new Date('2026-11-26T10:00:00Z'));
    for (let i = 0; i < SIGNUP_IP_RATE_LIMIT.limit + 1; i++) {
      await signUp(nth(i), { ...deps, ip: UNKNOWN_IP, clock });
    }
  });
});
