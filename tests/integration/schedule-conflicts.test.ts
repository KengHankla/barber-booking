import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { th } from '@/i18n/th';
import { wallToUtc } from '@/lib/time';
import { ManualClock } from '@/server/adapters/clock';
import { appointments, services, staffServices, tenants, workingHours } from '@/server/db/schema';
import { bookAppointment } from '@/server/modules/appointments/book';
import { createTimeOff, listTimeOff } from '@/server/modules/schedule/service';
import { getShopSettings, updateShopSettings } from '@/server/modules/tenants/service';
import { connectSystem, seedTenant, truncateAll, type SeededTenant } from './helpers';

const system = connectSystem();
const zone = 'Pacific/Auckland';
const now = new Date('2026-12-05T00:00:00Z');
const clock = new ManualClock(now);
const first = '2026-12-07';
const last = '2026-12-08';
const owner = (shop: SeededTenant) => ({
  tenantId: shop.tenantId,
  userId: shop.ownerUserId,
  role: 'owner' as const,
  staffId: null,
});
let shop: SeededTenant;

async function fixture(slug: string, depositMinor = 0) {
  const tenant = await seedTenant(system.db, slug);
  const { tenantId, linkedStaffId, unlinkedStaffId } = tenant;
  await system.db.update(tenants).set({ timezone: zone }).where(eq(tenants.id, tenantId));
  const [service] = await system.db
    .insert(services)
    .values({
      tenantId,
      name: 'Haircut snapshot',
      durationMinutes: 30,
      priceMinor: 1000,
      depositMinor,
    })
    .returning({ id: services.id });
  const providerIds = [linkedStaffId, unlinkedStaffId];
  await system.db
    .insert(staffServices)
    .values(providerIds.map((staffId) => ({ tenantId, staffId, serviceId: service!.id })));
  await system.db.insert(workingHours).values(
    providerIds.flatMap((staffId) =>
      [1, 2, 3, 7].map((weekday) => ({
        tenantId,
        staffId,
        weekday,
        startMinute: 0,
        endMinute: 1440,
      })),
    ),
  );
  return {
    ...tenant,
    book: (date: string, minute: number, staffId = linkedStaffId) =>
      bookAppointment(
        tenantId,
        {
          serviceId: service!.id,
          staffId,
          startsAt: wallToUtc(date, minute, zone).toISOString(),
          customerName: 'Test Customer',
          customerEmail: 'customer@example.test',
          customerPhone: '+66812345678',
          customerTimezone: zone,
          idempotencyKey: `${date}-${minute}-${staffId}`,
        },
        { now },
      ),
  };
}

let bookingShop: Awaited<ReturnType<typeof fixture>>;
beforeEach(async () => {
  await truncateAll(system.db);
  bookingShop = await fixture('conflicts-a');
  shop = bookingShop;
});
afterAll(() => system.close());

const create = (staffId: string | null = null, at = clock) =>
  createTimeOff(owner(shop), { staffId, startDate: first, endDate: last }, { clock: at });

describe('time off conflicts', () => {
  it('returns no conflicts for an empty shop', async () => {
    expect(await create()).toMatchObject({ conflicts: [] });
  });

  it('uses both inclusive Auckland dates and excludes adjacent bookings and another shop', async () => {
    const other = await fixture('conflicts-b');
    await other.book(first, 0);
    await bookingShop.book('2026-12-06', 23 * 60 + 30);
    const opening = await bookingShop.book(first, 0);
    const closing = await bookingShop.book(last, 23 * 60 + 30);
    await bookingShop.book('2026-12-09', 0);

    const saved = await create();
    expect(saved.conflicts).toEqual([
      {
        referenceCode: opening.referenceCode,
        startsAt: new Date('2026-12-06T11:00:00Z'),
        endsAt: new Date('2026-12-06T11:30:00Z'),
        serviceName: 'Haircut snapshot',
        staffName: opening.staffName,
        customerName: 'Test Customer',
      },
      {
        referenceCode: closing.referenceCode,
        startsAt: new Date('2026-12-08T10:30:00Z'),
        endsAt: new Date('2026-12-08T11:00:00Z'),
        serviceName: 'Haircut snapshot',
        staffName: closing.staffName,
        customerName: 'Test Customer',
      },
    ]);
    expect((await listTimeOff(owner(shop), { fromDate: first })).entries).toContainEqual(
      expect.objectContaining({ id: saved.id }),
    );
    const rows = await system.db.select({ status: appointments.status }).from(appointments);
    expect(rows).toEqual(Array.from({ length: 5 }, () => ({ status: 'confirmed' })));
    await expect(bookingShop.book(first, 60)).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('filters by staff and excludes cancelled, expired and unswept expired holds', async () => {
    const holds = await fixture('conflicts-holds', 500);
    shop = holds;
    const live = await holds.book(first, 60);
    await holds.book(first, 60, holds.unlinkedStaffId);
    for (const [minute, status, holdExpiresAt] of [
      [90, 'cancelled', null],
      [120, 'expired', null],
      [150, 'pending_payment', now],
    ] as const) {
      const booking = await holds.book(first, minute);
      await system.db
        .update(appointments)
        .set({ status, holdExpiresAt })
        .where(eq(appointments.referenceCode, booking.referenceCode));
    }
    expect((await create(holds.linkedStaffId)).conflicts.map((a) => a.referenceCode)).toEqual([
      live.referenceCode,
    ]);
  });
});

describe('timezone lock with real bookings', () => {
  const input = { name: 'Updated shop', timezone: 'Asia/Bangkok' };

  it('locks for a live hold and an in-progress confirmed booking', async () => {
    const holds = await fixture('settings-holds', 500);
    await holds.book(first, 60);
    await bookingShop.book(first, 60);
    for (const [tenant, at] of [
      [holds, clock],
      [shop, new ManualClock(wallToUtc(first, 75, zone))],
    ] as const) {
      expect(await getShopSettings(owner(tenant), { clock: at })).toMatchObject({
        timezone: zone,
        timezoneLocked: true,
      });
      await expect(updateShopSettings(owner(tenant), input, { clock: at })).rejects.toMatchObject({
        code: 'CONFLICT',
        fields: { timezone: th.settings.errors.timezoneHasUpcoming },
      });
    }
  });

  it('allows changing timezone with elapsed, cancelled and another tenant’s appointments', async () => {
    await bookingShop.book(first, 60);
    const cancelled = await bookingShop.book(first, 120);
    await system.db
      .update(appointments)
      .set({ status: 'cancelled' })
      .where(eq(appointments.referenceCode, cancelled.referenceCode));
    const other = await fixture('settings-other');
    await other.book(last, 60);
    const at = new ManualClock(wallToUtc(first, 90, zone));
    expect(await updateShopSettings(owner(shop), input, { clock: at })).toMatchObject({
      ...input,
      timezoneLocked: false,
    });
  });
});
