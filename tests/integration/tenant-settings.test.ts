import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { isAppError } from '@/lib/errors';
import { ManualClock } from '@/server/adapters/clock';
import { tenants } from '@/server/db/schema';
import type { TenantContext } from '@/server/modules/_shared/context';
import { getShopSettings, updateShopSettings } from '@/server/modules/tenants/service';
import { connectSystem, seedTenant, truncateAll, type SeededTenant } from './helpers';

/** T2.6 (US-09): owner edits shop name and timezone; zone change blocked by future bookings. */
const system = connectSystem();
let A: SeededTenant;
let B: SeededTenant;
let ownerA: TenantContext;
const clock = new ManualClock(new Date('2026-12-01T03:00:00Z'));

afterAll(async () => {
  await system.close();
});

beforeEach(async () => {
  await truncateAll(system.db);
  A = await seedTenant(system.db, 'settings-a');
  B = await seedTenant(system.db, 'settings-b');
  ownerA = { tenantId: A.tenantId, userId: A.ownerUserId, role: 'owner', staffId: null };
});

const rowOf = async (tenantId: string) =>
  (
    await system.db
      .select({ name: tenants.name, timezone: tenants.timezone, slug: tenants.slug })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
  )[0]!;

async function rejection(promise: Promise<unknown>) {
  return promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (e: unknown) => e,
  );
}

describe('getShopSettings', () => {
  it('returns name, slug, timezone and whether the zone may change', async () => {
    expect(await getShopSettings(ownerA, { clock })).toEqual({
      name: 'Shop settings-a',
      slug: 'settings-a',
      timezone: 'Asia/Bangkok',
      timezoneLocked: false,
    });
  });

  it('reports timezoneLocked when the shop has future appointments', async () => {
    const settings = await getShopSettings(ownerA, {
      clock,
      hasUpcomingAppointments: async () => true,
    });
    expect(settings.timezoneLocked).toBe(true);
  });
});

describe('updateShopSettings', () => {
  it('saves a trimmed name and a new IANA zone, only for this shop', async () => {
    const saved = await updateShopSettings(
      ownerA,
      { name: '  ร้านใหม่  ', timezone: 'Pacific/Auckland' },
      { clock },
    );
    expect(saved).toMatchObject({ name: 'ร้านใหม่', timezone: 'Pacific/Auckland' });
    expect(await rowOf(A.tenantId)).toEqual({
      name: 'ร้านใหม่',
      timezone: 'Pacific/Auckland',
      slug: 'settings-a',
    });
    expect(await rowOf(B.tenantId)).toMatchObject({
      name: 'Shop settings-b',
      timezone: 'Asia/Bangkok',
    });
  });

  it.each(['Mars/Olympus', '+07:00', 'asia/bangkok'])(
    'rejects invalid timezone %j with 422 and changes nothing',
    async (timezone) => {
      const error = await rejection(updateShopSettings(ownerA, { name: 'x', timezone }, { clock }));
      expect(isAppError(error, 'VALIDATION')).toBe(true);
      expect((error as { fields?: Record<string, string> }).fields).toHaveProperty('timezone');
      expect(await rowOf(A.tenantId)).toMatchObject({
        name: 'Shop settings-a',
        timezone: 'Asia/Bangkok',
      });
    },
  );

  it('ignores fields other than name and timezone (slug cannot change)', async () => {
    await updateShopSettings(
      ownerA,
      { name: 'ร้าน', timezone: 'Asia/Bangkok', slug: 'hijack', currency: 'USD' },
      { clock },
    );
    expect(await rowOf(A.tenantId)).toMatchObject({ slug: 'settings-a' });
  });

  it('refuses a timezone change while future appointments exist (ADR-0004), 409 on timezone', async () => {
    const seen: Date[] = [];
    const error = await rejection(
      updateShopSettings(
        ownerA,
        { name: 'Shop settings-a', timezone: 'America/New_York' },
        {
          clock,
          hasUpcomingAppointments: async (_tx, now) => {
            seen.push(now);
            return true;
          },
        },
      ),
    );
    expect(isAppError(error, 'CONFLICT')).toBe(true);
    expect((error as { fields?: Record<string, string> }).fields?.timezone).toMatch(/นัด/);
    expect(seen).toEqual([clock.now()]);
    expect(await rowOf(A.tenantId)).toMatchObject({ timezone: 'Asia/Bangkok' });
  });

  it('still allows renaming (same zone) while future appointments exist', async () => {
    const saved = await updateShopSettings(
      ownerA,
      { name: 'ชื่อใหม่', timezone: 'Asia/Bangkok' },
      { clock, hasUpcomingAppointments: async () => true },
    );
    expect(saved.name).toBe('ชื่อใหม่');
  });

  it('without a tenant context row (wrong tenant id) -> 404, nothing changes', async () => {
    const error = await rejection(
      updateShopSettings(
        { ...ownerA, tenantId: '00000000-0000-4000-8000-000000000000' },
        { name: 'x', timezone: 'Asia/Bangkok' },
        { clock },
      ),
    );
    expect(isAppError(error, 'NOT_FOUND')).toBe(true);
    expect(await rowOf(A.tenantId)).toMatchObject({ name: 'Shop settings-a' });
  });
});
