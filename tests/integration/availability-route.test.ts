import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { systemClock } from '@/server/adapters/clock';
import { services, staff, staffServices, tenants, timeOff, workingHours } from '@/server/db/schema';
import { th } from '@/i18n/th';
import { connectSystem, truncateAll } from './helpers';
import { GET } from '@/app/api/public/[slug]/availability/route';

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

  it('returns the shop timezone and Auckland wall time as the correct UTC instant', async () => {
    const response = await request(shopA.slug, `serviceId=${shopA.serviceId}&date=${MONDAY}`);
    const result = (await response.json()) as {
      tenantTimezone: string;
      slots: Array<{ startsAt: string }>;
    };
    expect(result.tenantTimezone).toBe('Pacific/Auckland');
    expect(result.slots[0]?.startsAt).toBe('2026-12-06T20:00:00.000Z');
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
  });
});
