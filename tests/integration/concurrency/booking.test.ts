import { randomInt } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { isAppError } from '@/lib/errors';
import { logger, serializeError } from '@/lib/logger';
import { getPgError } from '@/server/db/errors';
import { appointments, services, staff, staffServices, workingHours } from '@/server/db/schema';
import { bookAppointment } from '@/server/modules/appointments/book';
import { connectSystem, seedTenant, truncateAll } from '../helpers';
import { runTogether, seededShuffle } from '../../helpers/parallel';

/**
 * Concurrency harness for bookAppointment (T3.6, ADR-0002). Real PostgreSQL, real connections,
 * every request released from one barrier. Each scenario repeats ROUNDS times with a random order
 * (the seed is printed with any failure) and the outcome is checked in the database itself: the
 * result of bookAppointment is never trusted alone.
 *
 * Invariants for every round of every scenario:
 *   1. the database never holds two overlapping occupying appointments of one provider;
 *   2. every failed request failed with SLOT_TAKEN (no raw database error, no other code);
 *   3. the scenario's own expectation (exact winner count, one row per key, ...) holds.
 *
 * Note on concurrency: the application pool holds 10 connections, so up to 10 bookings are truly
 * in flight at once; the rest queue behind them. That is still the contested case (the same
 * slot, the same provider), and the deadlock counter printed at the end shows it.
 */

const system = connectSystem();
const NOW = new Date('2026-12-06T00:00:00.000Z');
const START = new Date('2026-12-07T03:00:00.000Z'); // Monday 10:00 Bangkok
const N = 20;
const ROUNDS = Number(process.env.CONCURRENCY_ROUNDS ?? 20);
if (!Number.isSafeInteger(ROUNDS) || ROUNDS < 20) {
  throw new RangeError('CONCURRENCY_ROUNDS must be an integer of at least 20');
}
const SCENARIO_TIMEOUT_MS = 5 * 60_000;

type Payload = ReturnType<typeof booking>;
type BookingOutcome =
  { ok: true; value: Awaited<ReturnType<typeof bookAppointment>> } | { ok: false; code: string };
type Outcomes = BookingOutcome[];

let fixture: { tenantId: string; serviceId: string; longServiceId: string; staffIds: string[] };
let keySequence = 0;
let deadlocksBefore = 0;
let retries = 0;

function booking(staffId: string, startsAt = START, idempotencyKey?: string) {
  return {
    customerName: 'Concurrency Customer',
    customerEmail: 'concurrency@example.test',
    serviceId: fixture.serviceId,
    staffId,
    startsAt: startsAt.toISOString(),
    customerTimezone: 'Asia/Bangkok',
    idempotencyKey: idempotencyKey ?? `concurrency-${keySequence++}`,
  };
}

/** Status events reference appointments (append-only for the app role), so they go first. */
async function clearAppointments() {
  await system.db.execute(
    sql`DELETE FROM appointment_status_events WHERE tenant_id = ${fixture.tenantId}::uuid`,
  );
  await system.db.delete(appointments).where(sql`tenant_id = ${fixture.tenantId}::uuid`);
}

async function deadlockCount(): Promise<number> {
  const rows = await system.db.execute<{ deadlocks: string }>(
    sql`SELECT deadlocks::text FROM pg_stat_database WHERE datname = current_database()`,
  );
  return Number(rows[0]?.deadlocks ?? 0);
}

/** Failure label that keeps the SQLSTATE and message of anything that is not an AppError. */
function describeFailure(error: unknown): string {
  if (isAppError(error, 'SLOT_TAKEN')) return error.code;
  const code = isAppError(error) ? error.code : (getPgError(error)?.code ?? 'UNKNOWN');
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : undefined;
  return `UNEXPECTED[${code} ${serializeError(cause ?? error).message.slice(0, 120)}]`;
}

async function concurrentBookings(
  payloads: readonly Payload[],
  seed: number,
  sideEffects: readonly (() => Promise<unknown>)[] = [],
): Promise<Outcomes> {
  const tasks: Array<() => Promise<BookingOutcome | { action: true }>> = [
    ...seededShuffle(payloads, seed).map((payload) => async (): Promise<BookingOutcome> => {
      try {
        return {
          ok: true,
          value: await bookAppointment(fixture.tenantId, payload, { now: NOW }),
        };
      } catch (error) {
        return { ok: false, code: describeFailure(error) };
      }
    }),
    ...sideEffects.map((effect) => async () => {
      await effect();
      return { action: true as const };
    }),
  ];
  const results = await runTogether(tasks);
  return results.filter((entry): entry is BookingOutcome => !('action' in entry));
}

async function overlappingPairs(): Promise<number> {
  const rows = await system.db.execute(sql`
    SELECT a.id
    FROM appointments a
    JOIN appointments b ON a.tenant_id = b.tenant_id
      AND a.staff_id = b.staff_id AND a.id < b.id
      AND tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(b.starts_at, b.ends_at, '[)')
    WHERE a.tenant_id = ${fixture.tenantId}::uuid
      AND a.status IN ('pending_payment', 'confirmed')
      AND b.status IN ('pending_payment', 'confirmed')
  `);
  return rows.length;
}

async function addAppointment(args: {
  staffId: string;
  startsAt: Date;
  status: 'confirmed' | 'pending_payment';
  holdExpiresAt?: Date | null;
  referenceCode: string;
}) {
  const end = new Date(args.startsAt.getTime() + 30 * 60_000);
  await system.db.execute(sql`
    INSERT INTO appointments (tenant_id, service_id, staff_id, reference_code, starts_at, ends_at,
      status, hold_expires_at, service_name, duration_minutes, price_minor, deposit_minor,
      currency, customer_name, customer_email, source)
    VALUES (${fixture.tenantId}::uuid, ${fixture.serviceId}::uuid, ${args.staffId}::uuid,
      ${args.referenceCode}, ${args.startsAt.toISOString()}::timestamptz, ${end.toISOString()}::timestamptz,
      ${args.status}, ${args.holdExpiresAt?.toISOString() ?? null}::timestamptz,
      'Haircut', 30, 12500, 2500, 'THB', 'Seeded', 'seeded@example.test', 'online')
  `);
}

const successes = (outcomes: Outcomes) => outcomes.filter((entry) => entry.ok);
const failures = (outcomes: Outcomes) => outcomes.filter((entry) => !entry.ok);

interface Scenario {
  /** Seed data and the requests for one round. */
  payloads: (round: number) => readonly Payload[] | Promise<readonly Payload[]>;
  /** Checks specific to the scenario (throws on violation). */
  verify: (outcomes: Outcomes) => Promise<void> | void;
  /** Work started in the same instant as the bookings (e.g. a cancellation). */
  sideEffects?: (round: number) => readonly (() => Promise<unknown>)[];
}

/**
 * Registers one test per scenario. The first assertion is the list of problems, each tagged with
 * round and seed, so a failure can be replayed and says exactly what went wrong.
 */
function scenario(name: string, spec: Scenario) {
  it(
    name,
    async () => {
      const startedAt = performance.now();
      const retriesBefore = retries;
      const problems: string[] = [];
      for (let round = 1; round <= ROUNDS; round += 1) {
        const seed = randomInt(1, 0x7fffffff);
        const tag = `round ${round}/${ROUNDS} seed=${seed}`;
        try {
          await clearAppointments();
          const outcomes = await concurrentBookings(
            await spec.payloads(round),
            seed,
            spec.sideEffects?.(round) ?? [],
          );
          const odd = failures(outcomes).filter(
            (entry) => !entry.ok && entry.code !== 'SLOT_TAKEN',
          );
          if (odd.length)
            problems.push(
              `${tag}: ${odd.length} request(s) failed with something other than SLOT_TAKEN: ` +
                [...new Set(odd.map((entry) => (!entry.ok ? entry.code : '')))].join(' | '),
            );
          try {
            await spec.verify(outcomes);
          } catch (error) {
            problems.push(`${tag}: ${(error as Error).message.split('\n')[0]}`);
          }
          const overlaps = await overlappingPairs();
          if (overlaps > 0)
            problems.push(`${tag}: ${overlaps} overlapping occupied appointment(s)`);
        } catch (error) {
          problems.push(`${tag}: harness error ${describeFailure(error)}`);
        }
      }
      console.info(
        `[concurrency] ${name}: ${((performance.now() - startedAt) / 1000).toFixed(2)}s, ${retries - retriesBefore} retries`,
      );
      if (problems.length)
        console.error([name, ...problems.slice(0, 4).map((line) => `  ${line}`)].join('\n'));
      expect(problems, `${name}: ${problems.length} problem round(s)`).toEqual([]);
    },
    SCENARIO_TIMEOUT_MS,
  );
}

beforeAll(async () => {
  deadlocksBefore = await deadlockCount();
  vi.spyOn(logger, 'debug').mockImplementation((_fields, message) => {
    if (message === 'Retrying booking insert') retries += 1;
  });
});

beforeEach(async () => {
  await truncateAll(system.db);
  const tenant = await seedTenant(system.db, 'race');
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
  const [longService] = await system.db
    .insert(services)
    .values({
      tenantId: tenant.tenantId,
      name: 'Colour',
      durationMinutes: 60,
      priceMinor: 40000,
      depositMinor: 0,
    })
    .returning({ id: services.id });
  const [second, third] = await system.db
    .insert(staff)
    .values([
      { tenantId: tenant.tenantId, displayName: 'Second barber', sortOrder: 1 },
      { tenantId: tenant.tenantId, displayName: 'Third barber', sortOrder: 2 },
    ])
    .returning({ id: staff.id });
  const staffIds = [tenant.linkedStaffId, tenant.unlinkedStaffId, second!.id, third!.id];
  await system.db.insert(staffServices).values(
    staffIds.flatMap((staffId) =>
      [service!.id, longService!.id].map((serviceId) => ({
        tenantId: tenant.tenantId,
        staffId,
        serviceId,
      })),
    ),
  );
  await system.db.insert(workingHours).values(
    staffIds.map((staffId) => ({
      tenantId: tenant.tenantId,
      staffId,
      weekday: 1,
      startMinute: 9 * 60,
      endMinute: 17 * 60,
    })),
  );
  fixture = {
    tenantId: tenant.tenantId,
    serviceId: service!.id,
    longServiceId: longService!.id,
    staffIds,
  };
});

afterAll(async () => {
  vi.restoreAllMocks();
  const detected = (await deadlockCount()) - deadlocksBefore;
  // Database-wide counter. A detected deadlock may lead to a retry or an idempotent replay.
  console.info(
    `[concurrency] ${ROUNDS} rounds per scenario, ${detected} PostgreSQL deadlock(s) detected, ${retries} booking retries`,
  );
  await system.close();
});

describe('booking concurrency against PostgreSQL', () => {
  scenario('one provider, one slot: exactly one winner, the rest get SLOT_TAKEN', {
    payloads: () => Array.from({ length: N }, () => booking(fixture.staffIds[0]!)),
    verify: (outcomes) => {
      expect(successes(outcomes)).toHaveLength(1);
      expect(failures(outcomes)).toHaveLength(N - 1);
    },
  });

  const offsets = [0, 30, 60, 90];
  scenario('partially overlapping starts: only a non-overlapping pair can succeed', {
    // A 60-minute service starting on the 30-minute grid at +0, +30, +60 and +90 minutes: +0 and
    // +30 overlap by half, +0 and +60 touch. The maximal sets of mutually compatible bookings are
    // {0,60}, {0,90} and {30,90}, all of size two: a third success is an overlap and fewer than two
    // is a request that was wrongly turned away.
    payloads: () =>
      Array.from({ length: N }, (_, index) => ({
        ...booking(
          fixture.staffIds[0]!,
          new Date(START.getTime() + offsets[index % offsets.length]! * 60_000),
        ),
        serviceId: fixture.longServiceId,
      })),
    verify: (outcomes) => {
      expect(successes(outcomes)).toHaveLength(2);
      expect(failures(outcomes)).toHaveLength(N - 2);
    },
  });

  scenario('"anyone" with four providers: exactly four winners, one per provider', {
    payloads: () => Array.from({ length: N }, () => booking('any')),
    verify: async (outcomes) => {
      expect(successes(outcomes)).toHaveLength(fixture.staffIds.length);
      const rows = await system.db
        .select({ staffId: appointments.staffId })
        .from(appointments)
        .where(
          sql`tenant_id = ${fixture.tenantId}::uuid AND starts_at = ${START.toISOString()}::timestamptz`,
        );
      expect(rows).toHaveLength(fixture.staffIds.length);
      expect(new Set(rows.map((row) => row.staffId)).size).toBe(fixture.staffIds.length);
    },
  });

  scenario('a cancellation racing with new bookings: at most one replacement', {
    // The old booking is cancelled in the same instant the replacements arrive. Requests that
    // read the slot before the cancellation committed are told SLOT_TAKEN, so zero replacements
    // is a legitimate outcome; two would be a double booking.
    payloads: async () => {
      await addAppointment({
        staffId: fixture.staffIds[0]!,
        startsAt: START,
        status: 'confirmed',
        referenceCode: `OLD${keySequence++}`,
      });
      return Array.from({ length: N }, () => booking(fixture.staffIds[0]!));
    },
    sideEffects: () => [
      () =>
        system.db
          .update(appointments)
          .set({ status: 'cancelled' })
          .where(sql`tenant_id = ${fixture.tenantId}::uuid AND reference_code LIKE 'OLD%'`),
    ],
    verify: async (outcomes) => {
      expect(successes(outcomes).length).toBeLessThanOrEqual(1);
      const occupying = await system.db.execute(sql`
        SELECT id FROM appointments
        WHERE tenant_id = ${fixture.tenantId}::uuid AND status IN ('pending_payment', 'confirmed')
      `);
      expect(occupying.length).toBeLessThanOrEqual(1);
    },
  });

  scenario('the same idempotency key sent N times: one appointment, N identical answers', {
    payloads: () =>
      Array.from({ length: N }, () =>
        booking(fixture.staffIds[0]!, START, 'same-concurrent-idempotency-key'),
      ),
    verify: async (outcomes) => {
      const codes = successes(outcomes).map((entry) => (entry.ok ? entry.value.referenceCode : ''));
      expect(codes).toHaveLength(N);
      expect(new Set(codes).size).toBe(1);
      const rows = await system.db
        .select({ id: appointments.id })
        .from(appointments)
        .where(sql`tenant_id = ${fixture.tenantId}::uuid`);
      expect(rows).toHaveLength(1);
    },
  });

  // Shop B is created once; its bookings are released in the same instant as shop A's.
  let shopB: { tenantId: string; serviceId: string; staffId: string } | undefined;
  let shopBOutcomes: Outcomes = [];
  scenario('two shops booking the same wall-clock time do not affect each other', {
    payloads: async () => {
      if (!shopB) {
        const other = await seedTenant(system.db, 'race-other');
        const [service] = await system.db
          .insert(services)
          .values({
            tenantId: other.tenantId,
            name: 'Other',
            durationMinutes: 30,
            priceMinor: 1000,
          })
          .returning({ id: services.id });
        await system.db.insert(staffServices).values({
          tenantId: other.tenantId,
          staffId: other.linkedStaffId,
          serviceId: service!.id,
        });
        await system.db.insert(workingHours).values({
          tenantId: other.tenantId,
          staffId: other.linkedStaffId,
          weekday: 1,
          startMinute: 9 * 60,
          endMinute: 17 * 60,
        });
        shopB = { tenantId: other.tenantId, serviceId: service!.id, staffId: other.linkedStaffId };
      }
      await system.db.execute(
        sql`DELETE FROM appointment_status_events WHERE tenant_id = ${shopB.tenantId}::uuid`,
      );
      await system.db.delete(appointments).where(sql`tenant_id = ${shopB.tenantId}::uuid`);
      shopBOutcomes = [];
      return Array.from({ length: N / 2 }, () => booking(fixture.staffIds[0]!));
    },
    sideEffects: () =>
      Array.from({ length: N / 2 }, () => async () => {
        const request = {
          ...booking(shopB!.staffId),
          serviceId: shopB!.serviceId,
          idempotencyKey: `other-${keySequence++}`,
        };
        try {
          shopBOutcomes.push({
            ok: true,
            value: await bookAppointment(shopB!.tenantId, request, { now: NOW }),
          });
        } catch (error) {
          shopBOutcomes.push({ ok: false, code: describeFailure(error) });
        }
      }),
    verify: (outcomes) => {
      expect(successes(outcomes), 'shop A winners').toHaveLength(1);
      expect(successes(shopBOutcomes), 'shop B winners').toHaveLength(1);
      expect(
        failures(shopBOutcomes).filter((entry) => !entry.ok && entry.code !== 'SLOT_TAKEN'),
        'shop B unexpected failures',
      ).toHaveLength(0);
    },
  });

  scenario('expired and active holds: an expired hold frees its slot, an active one does not', {
    payloads: async () => {
      const expiredSlot = new Date(START.getTime());
      const activeSlot = new Date(START.getTime() + 60 * 60_000);
      await addAppointment({
        staffId: fixture.staffIds[0]!,
        startsAt: expiredSlot,
        status: 'pending_payment',
        holdExpiresAt: new Date(NOW.getTime() - 1000),
        referenceCode: `EXP${keySequence++}`,
      });
      await addAppointment({
        staffId: fixture.staffIds[0]!,
        startsAt: activeSlot,
        status: 'pending_payment',
        holdExpiresAt: new Date(NOW.getTime() + 60_000),
        referenceCode: `ACT${keySequence++}`,
      });
      return [
        ...Array.from({ length: N / 2 }, () => booking(fixture.staffIds[0]!, expiredSlot)),
        ...Array.from({ length: N / 2 }, () => booking(fixture.staffIds[0]!, activeSlot)),
      ];
    },
    verify: async (outcomes) => {
      expect(successes(outcomes)).toHaveLength(1);
      expect(failures(outcomes)).toHaveLength(N - 1);
      const active = await system.db
        .select({ status: appointments.status })
        .from(appointments)
        .where(
          sql`tenant_id = ${fixture.tenantId}::uuid AND starts_at = ${new Date(START.getTime() + 60 * 60_000).toISOString()}::timestamptz`,
        );
      expect(active).toHaveLength(1);
      expect(active[0]!.status).toBe('pending_payment');
    },
  });
});
