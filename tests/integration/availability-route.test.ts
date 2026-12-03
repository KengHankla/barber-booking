import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { systemClock } from '@/server/adapters/clock';
import { services, staff, staffServices, tenants, timeOff, workingHours } from '@/server/db/schema';
import { th } from '@/i18n/th';
import { logger } from '@/lib/logger';
import * as availabilityService from '@/server/modules/availability/service';
import { connectSystem, truncateAll } from './helpers';
import { GET } from '@/app/api/public/[slug]/availability/route';

vi.mock('@/server/auth/client-ip', () => ({
  clientIp: (headers: Headers) => headers.get('x-forwarded-for') ?? 'unknown',
}));

const system = connectSystem();
const NOW = new Date('2026-12-01T00:00:00.000Z');
const MONDAY = '2026-12-07';
let shopA: {
  id: string;
  slug: string;
  serviceId: string;
  staffId: string;
  inactiveStaffId: string;
  unlinkedStaffId: string;
};
let shopB: { id: string; slug: string; serviceId: string; staffId: string };

afterAll(async () => system.close());

async function request(slug: string, query: string, ip = '198.51.100.44') {
  return GET(
    new Request(`http://localhost/api/public/${slug}/availability?${query}`, {
      headers: { 'x-forwarded-for': ip },
    }),
    { params: Promise.resolve({ slug }) },
  );
}

beforeEach(async () => {
  vi.spyOn(systemClock, 'now').mockReturnValue(NOW);
  await truncateAll(system.db);
  const [a] = await system.db
    .insert(tenants)
    .values({ slug: 'availability-a', name: 'Shop Auckland', timezone: 'Pacific/Auckland' })
    .returning({ id: tenants.id, slug: tenants.slug });
  const [b] = await system.db
    .insert(tenants)
    .values({ slug: 'availability-b', name: 'Private Shop B', timezone: 'Asia/Bangkok' })
    .returning({ id: tenants.id, slug: tenants.slug });
  const [serviceA] = await system.db
    .insert(services)
    .values({ tenantId: a!.id, name: 'Auckland haircut', durationMinutes: 30, priceMinor: 1000 })
    .returning({ id: services.id });
  const [serviceB] = await system.db
    .insert(services)
    .values({ tenantId: b!.id, name: 'Secret service B', durationMinutes: 30, priceMinor: 1000 })
    .returning({ id: services.id });
  const [staffA] = await system.db
    .insert(staff)
    .values({ tenantId: a!.id, displayName: 'Active Auckland barber' })
    .returning({ id: staff.id });
  const [inactiveStaff] = await system.db
    .insert(staff)
    .values({ tenantId: a!.id, displayName: 'Closed barber', active: false })
    .returning({ id: staff.id });
  const [unlinkedStaff] = await system.db
    .insert(staff)
    .values({ tenantId: a!.id, displayName: 'Unlinked barber' })
    .returning({ id: staff.id });
  const [staffB] = await system.db
    .insert(staff)
    .values({ tenantId: b!.id, displayName: 'Private barber B' })
    .returning({ id: staff.id });
  await system.db.insert(staffServices).values([
    { tenantId: a!.id, staffId: staffA!.id, serviceId: serviceA!.id },
    { tenantId: a!.id, staffId: inactiveStaff!.id, serviceId: serviceA!.id },
    { tenantId: b!.id, staffId: staffB!.id, serviceId: serviceB!.id },
  ]);
  await system.db.insert(workingHours).values(
    [staffA!.id, inactiveStaff!.id].flatMap((staffId) =>
      [1, 2].map((weekday) => ({
        tenantId: a!.id,
        staffId,
        weekday,
        startMinute: 9 * 60,
        endMinute: 10 * 60,
      })),
    ),
  );
  shopA = {
    id: a!.id,
    slug: a!.slug,
    serviceId: serviceA!.id,
    staffId: staffA!.id,
    inactiveStaffId: inactiveStaff!.id,
    unlinkedStaffId: unlinkedStaff!.id,
  };
  shopB = { id: b!.id, slug: b!.slug, serviceId: serviceB!.id, staffId: staffB!.id };
});

describe('GET /api/public/[slug]/availability', () => {
  it('returns 404 for an unknown shop', async () => {
    const response = await request('missing-shop', `serviceId=${shopA.serviceId}&date=${MONDAY}`);
    expect(response.status).toBe(404);
  });

  it('does not expose another shop service or staff identifiers or data', async () => {
    for (const query of [
      `serviceId=${shopB.serviceId}&date=${MONDAY}`,
      `serviceId=${shopA.serviceId}&staffId=${shopB.staffId}&date=${MONDAY}`,
    ]) {
      const response = await request(shopA.slug, query);
      expect(response.status).toBe(404);
      const body = await response.text();
      expect(body).not.toContain(shopB.serviceId);
      expect(body).not.toContain(shopB.staffId);
      expect(body).not.toContain('Private Shop B');
      expect(body).not.toContain('Secret service B');
    }
  });

  it('hides inactive and unlinked providers, and omits staffId for anyone booking', async () => {
    const response = await request(shopA.slug, `serviceId=${shopA.serviceId}&date=${MONDAY}`);
    expect(response.status).toBe(200);
    const result = (await response.json()) as { slots: Array<Record<string, unknown>> };
    expect(result.slots.length).toBeGreaterThan(0);
    expect(result.slots[0]).not.toHaveProperty('staffId');
    expect(JSON.stringify(result)).not.toContain('Closed barber');

    for (const id of [shopA.inactiveStaffId, shopA.unlinkedStaffId]) {
      const direct = await request(
        shopA.slug,
        `serviceId=${shopA.serviceId}&staffId=${id}&date=${MONDAY}`,
      );
      expect(direct.status).toBe(404);
    }
  });

  it('merges identical slots from multiple staff into one slot without exposing provider IDs', async () => {
    const before = await request(shopA.slug, `serviceId=${shopA.serviceId}&date=${MONDAY}`);
    const beforeBody = (await before.json()) as { slots: Array<{ startsAt: string }> };
    const [second] = await system.db
      .insert(staff)
      .values({ tenantId: shopA.id, displayName: 'Second active barber' })
      .returning({ id: staff.id });
    await system.db.insert(staffServices).values({
      tenantId: shopA.id,
      staffId: second!.id,
      serviceId: shopA.serviceId,
    });
    await system.db.insert(workingHours).values({
      tenantId: shopA.id,
      staffId: second!.id,
      weekday: 1,
      startMinute: 9 * 60,
      endMinute: 10 * 60,
    });

    const response = await request(shopA.slug, `serviceId=${shopA.serviceId}&date=${MONDAY}`);
    const result = (await response.json()) as {
      slots: Array<Record<string, unknown> & { startsAt: string }>;
    };
    expect(result.slots).toHaveLength(beforeBody.slots.length);
    expect(new Set(result.slots.map((slot) => slot.startsAt)).size).toBe(result.slots.length);
    expect(JSON.stringify(result)).not.toContain(second!.id);
    expect(result.slots[0]).not.toHaveProperty('staffId');
  });

  it('returns the shop timezone and Auckland wall time as the correct UTC instant', async () => {
    const response = await request(shopA.slug, `serviceId=${shopA.serviceId}&date=${MONDAY}`);
    const result = (await response.json()) as {
      tenantTimezone: string;
      slots: Array<{ startsAt: string }>;
    };
    expect(result.tenantTimezone).toBe('Pacific/Auckland');
    expect(result.slots[0]?.startsAt).toBe('2026-12-06T20:00:00.000Z');
  });

  it.each([
    { date: '2026-09-27', before: '2026-09-25T12:00:00.000Z', hours: 23 },
    { date: '2026-04-05', before: '2026-04-03T12:00:00.000Z', hours: 25 },
  ])('uses a $hours-hour Auckland day on $date', async ({ date, before, hours }) => {
    await system.db.insert(workingHours).values({
      tenantId: shopA.id,
      staffId: shopA.staffId,
      weekday: 7,
      startMinute: 0,
      endMinute: 1440,
    });
    vi.spyOn(systemClock, 'now').mockReturnValue(new Date(before));
    const response = await request(
      shopA.slug,
      `serviceId=${shopA.serviceId}&staffId=${shopA.staffId}&date=${date}`,
    );
    const result = (await response.json()) as {
      slots: Array<{ startsAt: string; endsAt: string }>;
    };
    expect(response.status).toBe(200);
    expect(Date.parse(result.slots.at(-1)!.endsAt) - Date.parse(result.slots[0]!.startsAt)).toBe(
      hours * 60 * 60 * 1000,
    );
  });

  it('includes the min-notice boundary and the max-advance date, then excludes the following day', async () => {
    // Auckland 09:00 on Monday is 20:00Z on Sunday. Default min notice is 120 minutes.
    vi.spyOn(systemClock, 'now').mockReturnValue(new Date('2026-12-06T18:00:00.000Z'));
    const atBoundary = await request(shopA.slug, `serviceId=${shopA.serviceId}&date=${MONDAY}`);
    const atBoundaryBody = (await atBoundary.json()) as { slots: Array<{ startsAt: string }> };
    expect(atBoundaryBody.slots[0]?.startsAt).toBe('2026-12-06T20:00:00.000Z');

    // With the fixed default maxAdvanceDays=60, local 2027-01-30 is inclusive.
    await system.db.insert(workingHours).values({
      tenantId: shopA.id,
      staffId: shopA.staffId,
      weekday: 6,
      startMinute: 9 * 60,
      endMinute: 10 * 60,
    });
    vi.spyOn(systemClock, 'now').mockReturnValue(NOW);
    const maxDate = await request(shopA.slug, `serviceId=${shopA.serviceId}&date=2027-01-30`);
    const maxDateBody = (await maxDate.json()) as { slots: unknown[] };
    expect(maxDateBody.slots.length).toBeGreaterThan(0);
    const afterMax = await request(shopA.slug, `serviceId=${shopA.serviceId}&date=2027-01-31`);
    const afterMaxBody = (await afterMax.json()) as { slots: unknown[] };
    expect(afterMaxBody.slots).toEqual([]);
  });

  it('returns no slots on a whole-shop holiday and the next open date', async () => {
    await system.db.insert(timeOff).values({
      tenantId: shopA.id,
      staffId: null,
      startDate: MONDAY,
      endDate: MONDAY,
    });
    const response = await request(shopA.slug, `serviceId=${shopA.serviceId}&date=${MONDAY}`);
    const result = (await response.json()) as { slots: unknown[]; nextAvailableDate: string };
    expect(result.slots).toEqual([]);
    expect(result.nextAvailableDate).toBe('2026-12-08');
  });

  it('does not suggest a next date through a 15-day whole-shop closure', async () => {
    await system.db.insert(timeOff).values({
      tenantId: shopA.id,
      staffId: null,
      startDate: '2026-12-07',
      endDate: '2026-12-21',
    });
    const response = await request(shopA.slug, `serviceId=${shopA.serviceId}&date=${MONDAY}`);
    const result = (await response.json()) as {
      slots: unknown[];
      nextAvailableDate: string | null;
    };
    expect(result.slots).toEqual([]);
    expect(result.nextAvailableDate).toBeNull();
  });

  it('resolves slugs case-insensitively and does not resolve reserved slugs', async () => {
    for (const slug of [shopA.slug, shopA.slug.toUpperCase()]) {
      const response = await request(slug, `serviceId=${shopA.serviceId}&date=${MONDAY}`);
      expect(response.status).toBe(200);
    }
    for (const slug of ['api', 'app', 'login']) {
      const response = await request(slug, `serviceId=${shopA.serviceId}&date=${MONDAY}`);
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain('Shop Auckland');
    }
  });

  it('rejects impossible local dates', async () => {
    const response = await request(shopA.slug, `serviceId=${shopA.serviceId}&date=2026-02-30`);
    expect(response.status).toBe(400);
  });

  it('ignores unknown query fields and returns the same availability', async () => {
    const regular = await request(shopA.slug, `serviceId=${shopA.serviceId}&date=${MONDAY}`);
    const withTracking = await request(
      shopA.slug,
      `serviceId=${shopA.serviceId}&date=${MONDAY}&utm_source=newsletter`,
    );

    expect(withTracking.status).toBe(200);
    expect(await withTracking.json()).toEqual(await regular.json());
  });

  it.each([
    ['serviceId', th.availability.errors.serviceIdRequired],
    ['staffId', th.availability.errors.staffIdInvalid],
    ['date', th.availability.errors.dateInvalid],
  ] as const)('rejects duplicate %s query keys with a field error', async (field, message) => {
    const values = {
      serviceId: shopA.serviceId,
      staffId: shopA.staffId,
      date: MONDAY,
    };
    const response = await request(
      shopA.slug,
      `serviceId=${shopA.serviceId}&staffId=${shopA.staffId}&date=${MONDAY}&${field}=${values[field]}`,
    );
    const result = (await response.json()) as { code: string; fields: Record<string, string> };

    expect(response.status).toBe(400);
    expect(result.code).toBe('VALIDATION');
    expect(result.fields[field]).toBe(message);
  });

  it('logs unexpected failures with route context and without request details', async () => {
    const error = new Error('availability database failed');
    const getAvailability = vi
      .spyOn(availabilityService, 'getAvailability')
      .mockRejectedValue(error);
    const logError = vi.spyOn(logger, 'error').mockImplementation(() => logger);
    try {
      const response = await request(shopA.slug, `serviceId=${shopA.serviceId}&date=${MONDAY}`);
      expect(response.status).toBe(500);
      expect(await response.json()).toMatchObject({ code: 'INTERNAL' });
      expect(logError).toHaveBeenCalledWith(
        expect.objectContaining({
          slug: shopA.slug,
          route: '/api/public/[slug]/availability',
          err: error,
        }),
        'Availability request failed',
      );
      expect(JSON.stringify(logError.mock.calls)).not.toContain('198.51.100.44');
      expect(JSON.stringify(logError.mock.calls)).not.toContain('serviceId=');
    } finally {
      getAvailability.mockRestore();
      logError.mockRestore();
    }
  });

  it('returns 404 for an inactive service and an empty list when no linked staff has hours', async () => {
    await system.db.update(services).set({ active: false }).where(eq(services.id, shopA.serviceId));
    const inactive = await request(shopA.slug, `serviceId=${shopA.serviceId}&date=${MONDAY}`);
    expect(inactive.status).toBe(404);

    await system.db.update(services).set({ active: true }).where(eq(services.id, shopA.serviceId));
    await system.db.delete(workingHours).where(eq(workingHours.staffId, shopA.staffId));
    const response = await request(shopA.slug, `serviceId=${shopA.serviceId}&date=${MONDAY}`);
    const result = (await response.json()) as {
      slots: unknown[];
      nextAvailableDate: string | null;
    };
    expect(response.status).toBe(200);
    expect(result.slots).toEqual([]);
    expect(result.nextAvailableDate).toBeNull();

    const [unassignedService] = await system.db
      .insert(services)
      .values({
        tenantId: shopA.id,
        name: 'Unassigned service',
        durationMinutes: 30,
        priceMinor: 1000,
      })
      .returning({ id: services.id });
    const noProvider = await request(
      shopA.slug,
      `serviceId=${unassignedService!.id}&date=${MONDAY}`,
    );
    const noProviderBody = (await noProvider.json()) as { slots: unknown[] };
    expect(noProvider.status).toBe(200);
    expect(noProviderBody.slots).toEqual([]);
  });

  it('does not return slots when the service is longer than its shift', async () => {
    await system.db
      .update(services)
      .set({ durationMinutes: 90 })
      .where(eq(services.id, shopA.serviceId));
    const response = await request(shopA.slug, `serviceId=${shopA.serviceId}&date=${MONDAY}`);
    const result = (await response.json()) as {
      slots: unknown[];
      nextAvailableDate: string | null;
    };
    expect(result.slots).toEqual([]);
    expect(result.nextAvailableDate).toBeNull();
  });

  it('returns Thai validation errors for malformed serviceId and staffId', async () => {
    for (const query of [
      `serviceId=bad&date=${MONDAY}`,
      `serviceId=${shopA.serviceId}&staffId=bad&date=${MONDAY}`,
    ]) {
      const response = await request(shopA.slug, query);
      expect(response.status).toBe(400);
      const result = (await response.json()) as { fields: Record<string, string> };
      expect(Object.values(result.fields)).toContain(th.availability.errors.uuidInvalid);
      expect(JSON.stringify(result)).not.toContain('Invalid UUID');
    }
  });

  it('returns 429 and Retry-After after the public rate limit is exceeded', async () => {
    const ip = '198.51.100.77';
    const query = `serviceId=${shopA.serviceId}&date=${MONDAY}`;
    for (let index = 0; index < 60; index++) await request('missing-shop', query, ip);
    const response = await request('missing-shop', query, ip);
    expect(response.status).toBe(429);
    expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0);
    const otherIp = await request('missing-shop', query, '198.51.100.78');
    expect(otherIp.status).toBe(404);
  });
});
