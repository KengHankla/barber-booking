import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
import { connectApp, connectSystem, seedTenant, truncateAll } from './helpers';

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
