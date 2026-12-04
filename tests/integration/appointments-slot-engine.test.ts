import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { computeSlots } from '@/server/modules/availability/slots';
import type { AppointmentStatus } from '@/server/modules/availability/types';
import { getPgError, PG_ERROR } from '@/server/db/errors';
import { services } from '@/server/db/schema';
import { connectSystem, seedTenant } from './helpers';

const system = connectSystem();
let sequence = 0;
const statuses: AppointmentStatus[] = [
  'pending_payment',
  'confirmed',
  'completed',
  'no_show',
  'cancelled',
  'expired',
];

afterAll(async () => system.close());

describe('appointment exclusion constraint matches the slot engine', () => {
  it('agrees for every status, with the expired-hold database limitation documented', async () => {
    const outcomes: Array<{ status: string; dbBlocks: boolean; engineBlocks: boolean }> = [];
    for (const [index, status] of statuses.entries()) {
      for (const holdExpired of status === 'pending_payment' ? [false, true] : [false]) {
        const suffix = `${Date.now()}-${sequence++}`;
        const tenant = await seedTenant(system.db, `slot-parity-${suffix}`);
        const [service] = await system.db
          .insert(services)
          .values({
            tenantId: tenant.tenantId,
            name: 'Cut',
            durationMinutes: 30,
            priceMinor: 50000,
            depositMinor: 0,
          })
          .returning({ id: services.id });
        const localHour = 9 + index;
        const start = `2035-01-01T${String(localHour - 7).padStart(2, '0')}:00:00Z`;
        const end = `2035-01-01T${String(localHour - 7).padStart(2, '0')}:45:00Z`;
        const holdExpiresAt = holdExpired ? '2034-01-01T00:00:00Z' : '2035-01-01T00:00:00Z';
        await system.db.execute(sql`
          INSERT INTO appointments (
            tenant_id, service_id, staff_id, reference_code, starts_at, ends_at, status,
            hold_expires_at, service_name, duration_minutes, price_minor, deposit_minor,
            currency, customer_name, customer_email, source
          ) VALUES (
            ${tenant.tenantId}::uuid, ${service!.id}::uuid, ${tenant.linkedStaffId}::uuid,
            ${`PARITY${sequence}`}, ${start}::timestamptz, ${end}::timestamptz, ${status},
            ${status === 'pending_payment' ? holdExpiresAt : null}::timestamptz,
            'Cut', 30, 50000, 0, 'THB', 'Customer', 'user@example.test', 'online'
          )
        `);

        const candidateStart = new Date(new Date(start).getTime() + 10 * 60_000);
        const candidateEnd = new Date(candidateStart.getTime() + 30 * 60_000);
        const insert = await system.db
          .execute(
            sql`
          INSERT INTO appointments (
            tenant_id, service_id, staff_id, reference_code, starts_at, ends_at, status,
            hold_expires_at, service_name, duration_minutes, price_minor, deposit_minor,
            currency, customer_name, customer_email, source
          ) VALUES (
            ${tenant.tenantId}::uuid, ${service!.id}::uuid, ${tenant.linkedStaffId}::uuid,
            ${`CANDIDATE${sequence}`}, ${candidateStart.toISOString()}::timestamptz,
            ${candidateEnd.toISOString()}::timestamptz, 'confirmed', NULL,
            'Cut', 30, 50000, 0, 'THB', 'Customer', 'user@example.test', 'online'
          )
        `,
          )
          .then(() => null)
          .catch((error: unknown) => error);
        const pgError = insert === null ? null : getPgError(insert);
        expect(insert === null || pgError?.code === PG_ERROR.EXCLUSION_VIOLATION).toBe(true);
        const dbBlocks = pgError?.code === PG_ERROR.EXCLUSION_VIOLATION;
        const now = new Date('2034-01-01T00:00:00Z');
        const result = computeSlots({
          date: '2035-01-01',
          tenant: { timezone: 'Asia/Bangkok' },
          policy: {
            holdMinutes: 15,
            reminderHoursBefore: 2,
            cancelDeadlineHours: 24,
            minNoticeMinutes: 0,
            maxAdvanceDays: 5000,
            slotStepMinutes: 5,
          },
          service: { durationMinutes: 30 },
          staffList: [{ id: tenant.linkedStaffId }],
          hours: [
            { staffId: tenant.linkedStaffId, weekday: 1, startMinute: 9 * 60, endMinute: 17 * 60 },
          ],
          breaks: [],
          timeOff: [],
          occupied: [
            {
              staffId: tenant.linkedStaffId,
              startsAt: new Date(start),
              endsAt: new Date(end),
              status,
              holdExpiresAt: status === 'pending_payment' ? new Date(holdExpiresAt) : null,
            },
          ],
          now,
        });
        const engineBlocks = !result[0]!.slots.some(
          (slot) => slot.startsAt.getTime() === candidateStart.getTime(),
        );
        outcomes.push({
          status:
            status === 'pending_payment' && holdExpired ? 'pending_payment (hold หมดอายุ)' : status,
          dbBlocks,
          engineBlocks,
        });

        // The partial exclusion predicate cannot use now(); an expired hold intentionally remains
        // in the database constraint until the expiration job changes its status.
        if (status === 'pending_payment' && holdExpired) {
          expect(dbBlocks).toBe(true);
          expect(engineBlocks).toBe(false);
        } else {
          expect(dbBlocks).toBe(engineBlocks);
        }
      }
    }
    expect(outcomes).toEqual([
      { status: 'pending_payment', dbBlocks: true, engineBlocks: true },
      { status: 'pending_payment (hold หมดอายุ)', dbBlocks: true, engineBlocks: false },
      { status: 'confirmed', dbBlocks: true, engineBlocks: true },
      { status: 'completed', dbBlocks: false, engineBlocks: false },
      { status: 'no_show', dbBlocks: false, engineBlocks: false },
      { status: 'cancelled', dbBlocks: false, engineBlocks: false },
      { status: 'expired', dbBlocks: false, engineBlocks: false },
    ]);
  });
});
