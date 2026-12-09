import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseLinkToken, verifyLink } from '@/lib/links';
import {
  appointments,
  appointmentStatusEvents,
  services,
  staff,
  staffServices,
  tenants,
  timeOff,
  staffBreaks,
  workingHours,
} from '@/server/db/schema';
import { getAvailability } from '@/server/modules/availability/service';
import * as availabilityQueries from '@/server/modules/availability/queries';
import { bookAppointment } from '@/server/modules/appointments/book';
import { POST } from '@/app/api/public/[slug]/appointments/route';
import ConfirmedPage from '@/app/[slug]/confirmed/[ref]/page';
import { getBookingConfirmation } from '@/server/modules/appointments/confirmation';
import { systemClock } from '@/server/adapters/clock';
import * as tenantDb from '@/server/db/tenant';
import * as tenantLookup from '@/server/modules/tenants/lookup';
import { logger } from '@/lib/logger';
import { th } from '@/i18n/th';
import { connectApp, connectSystem, seedTenant, truncateAll } from './helpers';

vi.mock('@/server/auth/client-ip', () => ({
  clientIp: (headers: Headers) => headers.get('x-forwarded-for') ?? 'unknown',
}));

const system = connectSystem();
const app = connectApp();
const NOW = new Date('2026-12-06T00:00:00.000Z');
const START = new Date('2026-12-07T03:00:00.000Z'); // Monday 10:00 Asia/Bangkok
let fixture: { tenantId: string; slug: string; serviceId: string; staffIds: string[] };
let sequence = 0;
const input = (staffId: string, key = `booking-key-${sequence++}`) => ({
  customerName: 'Test Customer',
  customerEmail: 'customer@example.test',
  serviceId: fixture.serviceId,
  staffId,
  startsAt: START.toISOString(),
  customerTimezone: 'Asia/Bangkok',
  idempotencyKey: key,
});

beforeEach(async () => {
  await truncateAll(system.db);
  const tenant = await seedTenant(system.db, `book-${Date.now()}-${sequence++}`);
  const [service] = await system.db
    .insert(services)
    .values({
      tenantId: tenant.tenantId,
      name: 'Haircut',
      durationMinutes: 30,
      priceMinor: 12500,
      depositMinor: 2500,
    })
    .returning({ id: services.id });
  const [second] = await system.db
    .insert(staff)
    .values({ tenantId: tenant.tenantId, displayName: 'Second barber', sortOrder: 1 })
    .returning({ id: staff.id });
  await system.db.insert(staffServices).values([
    { tenantId: tenant.tenantId, staffId: tenant.linkedStaffId, serviceId: service!.id },
    { tenantId: tenant.tenantId, staffId: tenant.unlinkedStaffId, serviceId: service!.id },
    { tenantId: tenant.tenantId, staffId: second!.id, serviceId: service!.id },
  ]);
  await system.db.insert(workingHours).values(
    [tenant.linkedStaffId, tenant.unlinkedStaffId, second!.id].map((staffId) => ({
      tenantId: tenant.tenantId,
      staffId,
      weekday: 1,
      startMinute: 9 * 60,
      endMinute: 17 * 60,
    })),
  );
  const [shop] = await system.db
    .select({ slug: tenants.slug })
    .from(tenants)
    .where(sql`id = ${tenant.tenantId}::uuid`);
  fixture = {
    tenantId: tenant.tenantId,
    slug: shop!.slug,
    serviceId: service!.id,
    staffIds: [tenant.linkedStaffId, tenant.unlinkedStaffId, second!.id],
  };
});
afterAll(async () => Promise.all([system.close(), app.close()]));
afterEach(() => vi.restoreAllMocks());

describe('public confirmation page', () => {
  it('returns the same 404 for invalid ownership and exposes only booking display data', async () => {
    const booking = await bookAppointment(
      fixture.tenantId,
      { ...input('any'), customerPhone: '+66812345678', customerTimezone: 'Europe/London' },
      { now: NOW },
    );
    const token = booking.manageLink.slice(3);
    const other = 'confirmation-other-shop';
    await seedTenant(system.db, other);
    const page = (slug: string, ref: string, t?: string | string[]) =>
      ConfirmedPage({
        params: Promise.resolve({ slug, ref }),
        searchParams: Promise.resolve({ t }),
      });
    const { referenceCode: ref } = booking;

    for (const [slug, code, proof] of [
      [fixture.slug, ref, undefined],
      [fixture.slug, ref, [token, token]],
      [fixture.slug, 'OTHERREF', token],
      [fixture.slug, ref, token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A')],
      [other, ref, token],
    ] as const) {
      await expect(
        page(slug, code, proof && typeof proof !== 'string' ? [...proof] : proof),
      ).rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
    }

    const result = await getBookingConfirmation(fixture.slug, ref, token);
    expect(result).toEqual({
      referenceCode: ref,
      serviceName: 'Haircut',
      staffName: booking.staffName,
      startsAt: booking.startsAt,
      endsAt: booking.endsAt,
      customerTimezone: 'Europe/London',
      timezone: 'Asia/Bangkok',
      shopName: `Shop ${fixture.slug}`,
    });
    const rendered = JSON.stringify(await page(fixture.slug, ref, token));
    expect(rendered).toContain('Europe/London');
    for (const value of ['Test Customer', 'customer@example.test', '+66812345678', token]) {
      expect(rendered).not.toContain(value);
    }
    await system.db
      .update(appointments)
      .set({ linkVersion: 1 })
      .where(eq(appointments.referenceCode, ref));
    await expect(page(fixture.slug, ref, token)).rejects.toMatchObject({
      digest: 'NEXT_HTTP_ERROR_FALLBACK;404',
    });
  });
});

describe('POST public appointments', () => {
  const post = (body: string, slug = fixture.slug, ip = '198.51.100.10') =>
    POST(
      new Request('http://localhost/api/public/appointments', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
        body,
      }),
      { params: Promise.resolve({ slug }) },
    );
  const payload = () => input(fixture.staffIds[0]!);

  it('returns the persisted public snapshot, strips server-owned fields and replays concurrent requests', async () => {
    vi.spyOn(systemClock, 'now').mockReturnValue(NOW);
    const submitted = JSON.stringify({
      ...payload(),
      customerPhone: '+66812345678',
      status: 'cancelled',
      source: 'manual',
      tenantId: crypto.randomUUID(),
      hold: true,
      note: 'ignored',
    });
    const responses = await Promise.all([post(submitted), post(submitted)]);
    for (const response of responses) {
      expect(response.status).toBe(201);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
    const [first, replay] = await Promise.all(responses.map((response) => response.json()));
    const rows = await system.db.select().from(appointments);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      tenantId: fixture.tenantId,
      source: 'online',
      status: 'confirmed',
      holdExpiresAt: null,
      serviceName: 'Haircut',
      durationMinutes: 30,
      priceMinor: 12500,
      customerPhone: '+66812345678',
    });
    expect(first).toEqual({
      referenceCode: rows[0]!.referenceCode,
      startsAt: START.toISOString(),
      endsAt: '2026-12-07T03:30:00.000Z',
      tenantTimezone: 'Asia/Bangkok',
      serviceName: 'Haircut',
      staffName: expect.any(String),
      manageLink: expect.stringMatching(/^\/b\//),
    });
    expect(replay).toEqual(first);
    const differentService = await post(
      JSON.stringify({ ...JSON.parse(submitted), serviceId: crypto.randomUUID() }),
    );
    expect(differentService.status).toBe(201);
    expect(await differentService.json()).toEqual(first);
  });

  it('returns 400 for malformed, oversized and invalid requests without inserting an appointment', async () => {
    vi.spyOn(systemClock, 'now').mockReturnValue(NOW);
    for (const body of [
      '{',
      JSON.stringify({ ...payload(), padding: 'ก'.repeat(6000) }),
      ...[
        { customerEmail: 'bad-email' },
        { customerEmail: undefined },
        { customerPhone: '0812345678' },
        { customerName: '  ' },
        { customerName: 'x'.repeat(121) },
      ].map((override) => JSON.stringify({ ...payload(), ...override })),
    ]) {
      const response = await post(body);
      expect(response.status).toBe(400);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(await response.json()).toMatchObject({ code: 'VALIDATION' });
    }
    expect(await system.db.select().from(appointments)).toHaveLength(0);
  });

  it('returns generic 404s for missing and cross-tenant resources', async () => {
    vi.spyOn(systemClock, 'now').mockReturnValue(NOW);
    const foreign = await seedTenant(system.db, 'foreign-booking');
    const [foreignService] = await system.db
      .insert(services)
      .values({
        tenantId: foreign.tenantId,
        name: 'Private service',
        durationMinutes: 30,
        priceMinor: 1,
      })
      .returning();
    const missing = await post(JSON.stringify(payload()), 'unknown-booking');
    expect(missing.status).toBe(404);
    const generic = await missing.json();
    for (const override of [
      { serviceId: crypto.randomUUID() },
      { serviceId: foreignService!.id },
      { staffId: crypto.randomUUID() },
      { staffId: foreign.linkedStaffId },
    ]) {
      const response = await post(JSON.stringify({ ...payload(), ...override }));
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual(generic);
    }
    expect(await system.db.select().from(appointments)).toHaveLength(0);
  });

  it('returns a private 409 for a taken slot and 422 for time rules', async () => {
    vi.spyOn(systemClock, 'now').mockReturnValue(NOW);
    expect(
      (await post(JSON.stringify({ ...payload(), customerPhone: '+66812345678' }))).status,
    ).toBe(201);
    const conflict = await post(JSON.stringify({ ...payload(), customerName: 'Another guest' }));
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({
      code: 'SLOT_TAKEN',
      message: expect.stringMatching(/[ก-๙]/),
    });
    for (const startsAt of [
      '2026-11-30T03:00:00Z',
      '2026-12-07T01:30:00Z',
      '2028-12-04T03:00:00Z',
    ]) {
      const response = await post(JSON.stringify({ ...payload(), startsAt }));
      expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({
        code: 'VALIDATION',
        fields: { startsAt: expect.any(String) },
      });
    }
    vi.mocked(systemClock.now).mockReturnValue(new Date(START.getTime() - 60_000));
    expect((await post(JSON.stringify(payload()))).status).toBe(422);
    expect(await system.db.select().from(appointments)).toHaveLength(1);
  });

  it('limits each IP and slug independently and sends Retry-After', async () => {
    vi.spyOn(systemClock, 'now').mockReturnValue(NOW);
    for (let attempt = 0; attempt < 10; attempt++) {
      expect(
        (await post(JSON.stringify({ ...payload(), serviceId: crypto.randomUUID() }))).status,
      ).toBe(404);
    }
    const limited = await post(JSON.stringify(payload()), fixture.slug.toUpperCase());
    expect(limited.status).toBe(429);
    expect(limited.headers.get('Retry-After')).toBe('60');
    expect((await post(JSON.stringify(payload()), 'different-slug')).status).toBe(404);
    expect((await post(JSON.stringify(payload()), fixture.slug, '198.51.100.11')).status).toBe(201);
  });

  it('returns a generic 500 and logs only public routing metadata on unexpected failures', async () => {
    vi.spyOn(systemClock, 'now').mockReturnValue(NOW);
    vi.spyOn(tenantLookup, 'findTenantBySlug').mockRejectedValueOnce(
      new Error(payload().customerEmail),
    );
    const log = vi.spyOn(logger, 'error');
    const response = await post(JSON.stringify(payload()));
    expect(response.status).toBe(500);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ code: 'INTERNAL', message: th.errors.INTERNAL });
    expect(log).toHaveBeenCalledExactlyOnceWith(
      { slug: fixture.slug, route: '/api/public/[slug]/appointments', code: 'INTERNAL' },
      'Appointment request failed',
    );
  });
});

describe('bookAppointment deadlock fallback', () => {
  function injectDeadlocks(failures: number) {
    let attempts = 0;
    const withTenant = tenantDb.withTenant;
    const hook = vi
      .spyOn(tenantDb, 'withTenant')
      .mockImplementation(
        <T>(ctx: Parameters<typeof withTenant>[0], fn: (tx: tenantDb.TenantTx) => Promise<T>) =>
          withTenant(ctx, (tx) => {
            const transaction = tx.transaction.bind(tx);
            vi.spyOn(tx, 'transaction').mockImplementation((callback) =>
              transaction((savepoint) => {
                if (++attempts <= failures) {
                  vi.spyOn(savepoint, 'execute').mockImplementationOnce(() => {
                    throw new Error('Simulated booking insert failure', {
                      cause: { code: '40P01' },
                    });
                  });
                }
                return callback(savepoint);
              }),
            );
            return fn(tx);
          }),
      );
    return { attempts: () => attempts, restore: () => hook.mockRestore() };
  }

  it.each([
    { selection: 'specific', failures: 1, attempts: 2, winner: 0 },
    { selection: 'any', failures: 4, attempts: 5, winner: 2 },
  ])(
    'retries $selection after $failures deadlock(s)',
    async ({ selection, failures, attempts, winner }) => {
      await system.db.update(staff).set({ sortOrder: 0 }).where(eq(staff.id, fixture.staffIds[0]!));
      await system.db.update(staff).set({ sortOrder: 2 }).where(eq(staff.id, fixture.staffIds[1]!));
      const injected = injectDeadlocks(failures);
      try {
        await bookAppointment(
          fixture.tenantId,
          input(selection === 'any' ? 'any' : fixture.staffIds[0]!),
          { now: NOW },
        );
        expect(injected.attempts()).toBe(attempts);
        const rows = await system.db.select().from(appointments);
        expect(rows).toHaveLength(1);
        expect(rows[0]?.staffId).toBe(fixture.staffIds[winner]);
      } finally {
        injected.restore();
      }
    },
  );

  it('returns SLOT_TAKEN after four deadlocked attempts for a specific provider', async () => {
    const injected = injectDeadlocks(Infinity);
    try {
      await expect(
        bookAppointment(fixture.tenantId, input(fixture.staffIds[0]!), { now: NOW }),
      ).rejects.toMatchObject({ code: 'SLOT_TAKEN' });
      expect(injected.attempts()).toBe(4);
      expect(await system.db.select().from(appointments)).toHaveLength(0);
    } finally {
      injected.restore();
    }
  });
});

describe('bookAppointment (PostgreSQL)', () => {
  it('creates a confirmed appointment snapshot and event with a verifiable manage link', async () => {
    const result = await bookAppointment(fixture.tenantId, input(fixture.staffIds[0]!), {
      now: NOW,
    });
    const rows = await system.db
      .select()
      .from(appointments)
      .where(sql`tenant_id = ${fixture.tenantId}::uuid`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: 'confirmed',
      serviceName: 'Haircut',
      durationMinutes: 30,
      priceMinor: 12500,
      depositMinor: 2500,
      currency: 'THB',
      source: 'online',
      customerName: 'Test Customer',
    });
    const events = await system.db
      .select()
      .from(appointmentStatusEvents)
      .where(sql`appointment_id = ${rows[0]!.id}::uuid`);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      fromStatus: null,
      toStatus: 'confirmed',
      actorType: 'customer',
    });
    expect(result.referenceCode).toMatch(/^[0-9ABCDEFGHJKMNPQRSTVWXYZ]{8}$/);
    expect(result.manageLink).toMatch(/^\/b\//);
    const token = result.manageLink.slice(3);
    expect(verifyLink({ kind: 'appointment', token, version: 0 })).toBe(true);
    expect(parseLinkToken(token)?.id).toBe(rows[0]!.id);
  });

  it('returns the same appointment for a repeated idempotency key and removes it from availability until cancelled', async () => {
    const payload = input(fixture.staffIds[0]!, 'same-idempotency-key');
    const first = await bookAppointment(fixture.tenantId, payload, { now: NOW });
    const second = await bookAppointment(fixture.tenantId, payload, { now: NOW });
    expect(second).toEqual(first);
    expect(
      await system.db
        .select()
        .from(appointments)
        .where(sql`tenant_id = ${fixture.tenantId}::uuid`),
    ).toHaveLength(1);
    const before = await getAvailability({
      slug: fixture.slug,
      serviceId: fixture.serviceId,
      staffId: fixture.staffIds[0],
      date: '2026-12-07',
      now: NOW,
    });
    expect(before.slots.some((slot) => slot.startsAt.getTime() === START.getTime())).toBe(false);
    await system.db
      .update(appointments)
      .set({ status: 'cancelled' })
      .where(sql`tenant_id = ${fixture.tenantId}::uuid`);
    const after = await getAvailability({
      slug: fixture.slug,
      serviceId: fixture.serviceId,
      staffId: fixture.staffIds[0],
      date: '2026-12-07',
      now: NOW,
    });
    expect(after.slots.some((slot) => slot.startsAt.getTime() === START.getTime())).toBe(true);
  });

  it('reports a committed booking as SLOT_TAKEN for another key', async () => {
    const staffId = fixture.staffIds[0]!;
    await bookAppointment(fixture.tenantId, input(staffId), { now: NOW });
    await expect(
      bookAppointment(fixture.tenantId, input(staffId), { now: NOW }),
    ).rejects.toMatchObject({ code: 'SLOT_TAKEN' });
  });

  it('returns the original booking when it commits between the key lookup and availability', async () => {
    const payload = input(fixture.staffIds[0]!);
    const reachedAvailability = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const load = availabilityQueries.loadAvailabilityData;
    const hook = vi
      .spyOn(availabilityQueries, 'loadAvailabilityData')
      .mockImplementationOnce(async (...args) => {
        reachedAvailability.resolve();
        await resume.promise;
        return load(...args);
      });

    const replay = bookAppointment(fixture.tenantId, payload, { now: NOW });
    try {
      await Promise.race([reachedAvailability.promise, replay]);
      const original = await bookAppointment(fixture.tenantId, payload, { now: NOW });
      resume.resolve();
      await expect(replay).resolves.toEqual(original);
    } finally {
      resume.resolve();
      await Promise.allSettled([replay]);
      hook.mockRestore();
    }
  });

  it('chooses the least-booked eligible provider, breaking ties by sort_order, including providers without login', async () => {
    const bookedStart = new Date('2026-12-07T04:00:00.000Z');
    await system.db.execute(
      sql`INSERT INTO appointments (tenant_id, service_id, staff_id, reference_code, starts_at, ends_at, status, service_name, duration_minutes, price_minor, deposit_minor, currency, customer_name, customer_email, source) VALUES (${fixture.tenantId}::uuid, ${fixture.serviceId}::uuid, ${fixture.staffIds[0]}::uuid, 'BUSY0001', ${bookedStart.toISOString()}::timestamptz, ${new Date(bookedStart.getTime() + 30 * 60000).toISOString()}::timestamptz, 'confirmed', 'Haircut', 30, 12500, 2500, 'THB', 'Existing', 'existing@example.test', 'online')`,
    );
    const result = await bookAppointment(fixture.tenantId, input('any'), { now: NOW });
    expect(result.staffName).toContain('No-login barber');
    expect(fixture.staffIds[1]).not.toBe(fixture.staffIds[2]);
  });

  it('sweeps an expired overlapping hold before inserting', async () => {
    await system.db.execute(
      sql`INSERT INTO appointments (tenant_id, service_id, staff_id, reference_code, starts_at, ends_at, status, hold_expires_at, service_name, duration_minutes, price_minor, deposit_minor, currency, customer_name, customer_email, source) VALUES (${fixture.tenantId}::uuid, ${fixture.serviceId}::uuid, ${fixture.staffIds[0]}::uuid, 'HOLD0001', ${START.toISOString()}::timestamptz, ${new Date(START.getTime() + 30 * 60000).toISOString()}::timestamptz, 'pending_payment', '2026-12-05T00:00:00Z'::timestamptz, 'Haircut', 30, 12500, 2500, 'THB', 'Existing', 'existing@example.test', 'online')`,
    );
    await bookAppointment(fixture.tenantId, input(fixture.staffIds[0]!), { now: NOW });
    const rows = await system.db
      .select({ status: appointments.status })
      .from(appointments)
      .where(sql`tenant_id = ${fixture.tenantId}::uuid`)
      .orderBy(appointments.referenceCode);
    expect(rows.map((row) => row.status).sort()).toEqual(['confirmed', 'expired']);
  });

  it('rejects past, too-soon, too-far, outside-hours, break, and holiday slots', async () => {
    const staffId = fixture.staffIds[0]!;
    await expect(
      bookAppointment(fixture.tenantId, input(staffId), { now: new Date('2026-12-07T04:00:00Z') }),
    ).rejects.toMatchObject({ code: 'VALIDATION', fields: { startsAt: expect.any(String) } });
    await expect(
      bookAppointment(
        fixture.tenantId,
        { ...input(staffId), startsAt: '2026-12-07T03:00:00Z' },
        { now: new Date('2026-12-07T01:30:00Z') },
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION', fields: { startsAt: expect.any(String) } });
    await expect(
      bookAppointment(
        fixture.tenantId,
        { ...input(staffId), startsAt: '2027-02-08T03:00:00Z' },
        { now: NOW },
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION', fields: { startsAt: expect.any(String) } });
    await expect(
      bookAppointment(
        fixture.tenantId,
        { ...input(staffId), startsAt: '2026-12-07T11:00:00Z' },
        { now: NOW },
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION', fields: { startsAt: expect.any(String) } });
    await system.db.insert(staffBreaks).values({
      tenantId: fixture.tenantId,
      staffId,
      weekday: 1,
      startMinute: 10 * 60,
      endMinute: 11 * 60,
    });
    await expect(
      bookAppointment(fixture.tenantId, input(staffId), { now: NOW }),
    ).rejects.toMatchObject({ code: 'VALIDATION', fields: { startsAt: expect.any(String) } });
  });

  it('rejects a shop holiday and a provider who is not assigned to the service', async () => {
    await system.db.insert(timeOff).values({
      tenantId: fixture.tenantId,
      staffId: null,
      startDate: '2026-12-07',
      endDate: '2026-12-07',
    });
    await expect(
      bookAppointment(fixture.tenantId, input(fixture.staffIds[0]!), { now: NOW }),
    ).rejects.toMatchObject({ code: 'VALIDATION', fields: { startsAt: expect.any(String) } });
    const [unassigned] = await system.db
      .insert(staff)
      .values({ tenantId: fixture.tenantId, displayName: 'Unassigned barber' })
      .returning({ id: staff.id });
    await system.db.insert(workingHours).values({
      tenantId: fixture.tenantId,
      staffId: unassigned!.id,
      weekday: 1,
      startMinute: 9 * 60,
      endMinute: 17 * 60,
    });
    await expect(
      bookAppointment(fixture.tenantId, input(unassigned!.id), { now: NOW }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('does not disclose a service or provider belonging to a different shop', async () => {
    const other = await seedTenant(system.db, `other-${Date.now()}-${sequence++}`);
    const [otherService] = await system.db
      .insert(services)
      .values({ tenantId: other.tenantId, name: 'Private', durationMinutes: 30, priceMinor: 1 })
      .returning({ id: services.id });
    await expect(
      bookAppointment(
        fixture.tenantId,
        { ...input(fixture.staffIds[0]!), serviceId: otherService!.id },
        { now: NOW },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      bookAppointment(
        fixture.tenantId,
        { ...input(other.linkedStaffId), serviceId: fixture.serviceId },
        { now: NOW },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
