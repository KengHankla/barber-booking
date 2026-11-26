import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isPgError, PG_ERROR, type PgErrorCode } from '@/server/db/errors';
import { services, staffBreaks, staffServices, timeOff, workingHours } from '@/server/db/schema';
import { runWithTenant, type TenantTx } from '@/server/db/tenant';
import { connectApp, connectSystem, seedTenant, truncateAll, type SeededTenant } from './helpers';

/**
 * T2.1 acceptance (docs/tasks.md): catalog + schedule tables enforce their invariants in the
 * database (schema.md section 3). Writes run as app_rw inside withTenant, like the app does.
 */
const app = connectApp();
const system = connectSystem();
let A: SeededTenant;
let B: SeededTenant;

beforeAll(async () => {
  await truncateAll(system.db);
  A = await seedTenant(system.db, 'sched-a');
  B = await seedTenant(system.db, 'sched-b');
});

afterAll(async () => {
  await Promise.all([app.close(), system.close()]);
});

const asA = <T>(fn: (tx: TenantTx) => Promise<T>) =>
  runWithTenant(app.db, { tenantId: A.tenantId }, fn);

async function expectPgError(
  promise: Promise<unknown>,
  code: PgErrorCode,
  constraint?: string,
): Promise<void> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error, 'expected the database to reject the write').toBeDefined();
  expect(isPgError(error, code, constraint), String(error)).toBe(true);
}

const shift = (staffId: string, weekday: number, startMinute: number, endMinute: number) => ({
  tenantId: A.tenantId,
  staffId,
  weekday,
  startMinute,
  endMinute,
});

describe('services', () => {
  const base = () => ({ tenantId: A.tenantId, name: 'ตัดผม', durationMinutes: 30 });

  it('accepts a valid service with deposit <= price', async () => {
    const [row] = await asA((tx) =>
      tx
        .insert(services)
        .values({ ...base(), priceMinor: 30_000, depositMinor: 30_000 })
        .returning(),
    );
    expect(row).toMatchObject({ depositMinor: 30_000, active: true, sortOrder: 0 });
  });

  it('defaults deposit to 0', async () => {
    const [row] = await asA((tx) =>
      tx
        .insert(services)
        .values({ ...base(), priceMinor: 100 })
        .returning(),
    );
    expect(row!.depositMinor).toBe(0);
  });

  it('rejects deposit > price', async () => {
    await expectPgError(
      asA((tx) => tx.insert(services).values({ ...base(), priceMinor: 100, depositMinor: 101 })),
      PG_ERROR.CHECK_VIOLATION,
      'services_deposit_check',
    );
  });

  it('rejects a negative price or deposit', async () => {
    await expectPgError(
      // deposit (0) > price (-1) also fails; PG reports whichever check runs first.
      asA((tx) => tx.insert(services).values({ ...base(), priceMinor: -1 })),
      PG_ERROR.CHECK_VIOLATION,
    );
    await expectPgError(
      asA((tx) => tx.insert(services).values({ ...base(), priceMinor: 10, depositMinor: -1 })),
      PG_ERROR.CHECK_VIOLATION,
      'services_deposit_check',
    );
  });

  it.each([4, 481])('rejects duration %i minutes (allowed 5-480)', async (durationMinutes) => {
    await expectPgError(
      asA((tx) => tx.insert(services).values({ ...base(), durationMinutes, priceMinor: 0 })),
      PG_ERROR.CHECK_VIOLATION,
      'services_duration_check',
    );
  });
});

describe('staff_services', () => {
  it('links a provider to a service of the same shop, once', async () => {
    const [svc] = await asA((tx) =>
      tx
        .insert(services)
        .values({ tenantId: A.tenantId, name: 'สระ', durationMinutes: 20, priceMinor: 0 })
        .returning({ id: services.id }),
    );
    const link = { tenantId: A.tenantId, staffId: A.unlinkedStaffId, serviceId: svc!.id };
    await asA((tx) => tx.insert(staffServices).values(link));
    await expectPgError(
      asA((tx) => tx.insert(staffServices).values(link)),
      PG_ERROR.UNIQUE_VIOLATION,
    );
  });

  it('composite FK rejects a provider of another shop', async () => {
    const [svc] = await asA((tx) =>
      tx
        .insert(services)
        .values({ tenantId: A.tenantId, name: 'โกนหนวด', durationMinutes: 15, priceMinor: 0 })
        .returning({ id: services.id }),
    );
    await expectPgError(
      asA((tx) =>
        tx
          .insert(staffServices)
          .values({ tenantId: A.tenantId, staffId: B.linkedStaffId, serviceId: svc!.id }),
      ),
      PG_ERROR.FOREIGN_KEY_VIOLATION,
      'staff_services_staff_fk',
    );
  });

  it('composite FK rejects a service of another shop', async () => {
    const [svcB] = await system.db
      .insert(services)
      .values({ tenantId: B.tenantId, name: 'B only', durationMinutes: 30, priceMinor: 0 })
      .returning({ id: services.id });
    await expectPgError(
      asA((tx) =>
        tx
          .insert(staffServices)
          .values({ tenantId: A.tenantId, staffId: A.linkedStaffId, serviceId: svcB!.id }),
      ),
      PG_ERROR.FOREIGN_KEY_VIOLATION,
      'staff_services_service_fk',
    );
  });
});

describe.each([
  ['working_hours', workingHours, 'working_hours'],
  ['staff_breaks', staffBreaks, 'staff_breaks'],
] as const)('%s', (_name, table, prefix) => {
  const insert = (rows: ReturnType<typeof shift> | ReturnType<typeof shift>[]) =>
    asA((tx) => tx.insert(table).values(Array.isArray(rows) ? rows : [rows]));

  it('accepts split shifts on one day and touching ranges ([) semantics)', async () => {
    await insert([
      shift(A.linkedStaffId, 1, 9 * 60, 12 * 60),
      shift(A.linkedStaffId, 1, 12 * 60, 13 * 60),
      shift(A.linkedStaffId, 1, 14 * 60, 1440),
    ]);
  });

  it('rejects overlapping ranges for the same provider and weekday', async () => {
    await insert(shift(A.linkedStaffId, 2, 9 * 60, 12 * 60));
    await expectPgError(
      insert(shift(A.linkedStaffId, 2, 11 * 60, 13 * 60)),
      PG_ERROR.EXCLUSION_VIOLATION,
      `${prefix}_no_overlap`,
    );
  });

  it('allows the same range on another weekday or for another provider', async () => {
    await insert([
      shift(A.linkedStaffId, 3, 9 * 60, 12 * 60),
      shift(A.linkedStaffId, 4, 9 * 60, 12 * 60),
      shift(A.unlinkedStaffId, 3, 9 * 60, 12 * 60),
    ]);
  });

  it.each([
    ['end == start', 600, 600],
    ['end < start', 600, 540],
    ['start < 0', -1, 60],
    ['end > 24:00', 1380, 1441],
  ])('rejects %s', async (_label, start, end) => {
    await expectPgError(
      insert(shift(A.linkedStaffId, 5, start, end)),
      PG_ERROR.CHECK_VIOLATION,
      `${prefix}_minutes_check`,
    );
  });

  it.each([0, 8])('rejects weekday %i (ISO 1-7)', async (weekday) => {
    await expectPgError(
      insert(shift(A.linkedStaffId, weekday, 60, 120)),
      PG_ERROR.CHECK_VIOLATION,
      `${prefix}_weekday_check`,
    );
  });

  it('composite FK rejects a provider of another shop', async () => {
    await expectPgError(
      insert(shift(B.linkedStaffId, 6, 60, 120)),
      PG_ERROR.FOREIGN_KEY_VIOLATION,
      `${prefix}_staff_fk`,
    );
  });
});

describe('time_off', () => {
  it('accepts a whole-shop day off (staff_id NULL) and a per-provider range', async () => {
    await asA((tx) =>
      tx.insert(timeOff).values([
        { tenantId: A.tenantId, staffId: null, startDate: '2026-12-31', endDate: '2026-12-31' },
        {
          tenantId: A.tenantId,
          staffId: A.linkedStaffId,
          startDate: '2026-12-01',
          endDate: '2026-12-03',
          reason: 'ลาพักร้อน',
        },
      ]),
    );
  });

  it('rejects end_date before start_date', async () => {
    await expectPgError(
      asA((tx) =>
        tx
          .insert(timeOff)
          .values({ tenantId: A.tenantId, startDate: '2026-12-02', endDate: '2026-12-01' }),
      ),
      PG_ERROR.CHECK_VIOLATION,
      'time_off_dates_check',
    );
  });

  it('composite FK rejects a provider of another shop', async () => {
    await expectPgError(
      asA((tx) =>
        tx.insert(timeOff).values({
          tenantId: A.tenantId,
          staffId: B.unlinkedStaffId,
          startDate: '2026-12-01',
          endDate: '2026-12-01',
        }),
      ),
      PG_ERROR.FOREIGN_KEY_VIOLATION,
      'time_off_staff_fk',
    );
  });
});

describe('RLS on the new tables', () => {
  it('tenant A cannot see or write tenant B rows', async () => {
    await system.db.insert(workingHours).values({
      tenantId: B.tenantId,
      staffId: B.linkedStaffId,
      weekday: 7,
      startMinute: 0,
      endMinute: 60,
    });
    const seen = await asA((tx) =>
      tx.select({ t: workingHours.tenantId }).from(workingHours).where(eq(workingHours.weekday, 7)),
    );
    expect(seen).toEqual([]);

    await expectPgError(
      asA((tx) =>
        tx
          .insert(services)
          .values({ tenantId: B.tenantId, name: 'x', durationMinutes: 30, priceMinor: 0 }),
      ),
      PG_ERROR.INSUFFICIENT_PRIVILEGE,
    );
  });

  it('app_rw without a tenant context sees 0 rows', async () => {
    for (const table of [services, staffServices, workingHours, staffBreaks, timeOff]) {
      const rows = await app.db.select({ n: sql<number>`count(*)::int` }).from(table);
      expect(rows).toEqual([{ n: 0 }]);
    }
  });
});
