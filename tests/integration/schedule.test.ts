import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { th } from '@/i18n/th';
import { isAppError, type AppError } from '@/lib/errors';
import { staffBreaks, timeOff, workingHours } from '@/server/db/schema';
import type { TenantContext } from '@/server/modules/_shared/context';
import {
  copyStaffSchedule,
  createTimeOff,
  deleteTimeOff,
  getStaffSchedule,
  listTimeOff,
  saveStaffSchedule,
} from '@/server/modules/schedule/service';
import { connectSystem, seedTenant, truncateAll, type SeededTenant } from './helpers';

/** T2.4 (US-07) weekly hours + breaks, copy to others; T2.5 (US-08) days off. */
const system = connectSystem();
let A: SeededTenant;
let B: SeededTenant;
let ownerA: TenantContext;

afterAll(async () => {
  await system.close();
});

beforeEach(async () => {
  await truncateAll(system.db);
  A = await seedTenant(system.db, 'sched-svc-a');
  B = await seedTenant(system.db, 'sched-svc-b');
  ownerA = { tenantId: A.tenantId, userId: A.ownerUserId, role: 'owner', staffId: null };
});

async function appError(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  if (!isAppError(error)) throw new Error(`expected an AppError, got ${String(error)}`);
  return error;
}

const H = (h: number, m = 0) => h * 60 + m;
const range = (startMinute: number, endMinute: number) => ({ startMinute, endMinute });

/** Mon-Fri 09:00-18:00 lunch 12:00-13:00; Saturday split shift; Sunday closed. */
const week = [1, 2, 3, 4, 5].map((weekday) => ({
  weekday,
  shifts: [range(H(9), H(18))],
  breaks: [range(H(12), H(13))],
}));
const saturday = {
  weekday: 6,
  shifts: [range(H(9), H(12)), range(H(13), 1440)],
  breaks: [],
};

const rowsOf = async (table: typeof workingHours | typeof staffBreaks, staffId: string) =>
  (
    await system.db
      .select({ weekday: table.weekday, start: table.startMinute, end: table.endMinute })
      .from(table)
      .where(eq(table.staffId, staffId))
      .orderBy(asc(table.weekday), asc(table.startMinute))
  ).map((r) => `${r.weekday}:${r.start}-${r.end}`);

describe('saveStaffSchedule / getStaffSchedule', () => {
  it('stores several shifts per day and breaks; reading back gives 7 days', async () => {
    await saveStaffSchedule(ownerA, { staffId: A.unlinkedStaffId, days: [...week, saturday] });

    expect(await rowsOf(workingHours, A.unlinkedStaffId)).toEqual([
      '1:540-1080',
      '2:540-1080',
      '3:540-1080',
      '4:540-1080',
      '5:540-1080',
      '6:540-720',
      '6:780-1440',
    ]);
    expect(await rowsOf(staffBreaks, A.unlinkedStaffId)).toHaveLength(5);

    const schedule = await getStaffSchedule(ownerA, A.unlinkedStaffId);
    expect(schedule.staff.id).toBe(A.unlinkedStaffId);
    expect(schedule.days.map((d) => d.weekday)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(schedule.days[5]).toEqual(saturday);
    expect(schedule.days[6]).toEqual({ weekday: 7, shifts: [], breaks: [] });
    expect(schedule.allStaff.map((s) => s.id).sort()).toEqual(
      [A.linkedStaffId, A.unlinkedStaffId].sort(),
    );
  });

  it('saving again replaces the whole week (closing a day removes its rows)', async () => {
    await saveStaffSchedule(ownerA, { staffId: A.unlinkedStaffId, days: week });
    await saveStaffSchedule(ownerA, {
      staffId: A.unlinkedStaffId,
      days: [{ weekday: 1, shifts: [range(H(10), H(14))], breaks: [] }],
    });
    expect(await rowsOf(workingHours, A.unlinkedStaffId)).toEqual(['1:600-840']);
    expect(await rowsOf(staffBreaks, A.unlinkedStaffId)).toEqual([]);
  });

  it('refuses a break outside working time with a Thai message and keeps the old week', async () => {
    await saveStaffSchedule(ownerA, { staffId: A.unlinkedStaffId, days: week });
    const error = await appError(
      saveStaffSchedule(ownerA, {
        staffId: A.unlinkedStaffId,
        days: [{ weekday: 1, shifts: [range(H(9), H(12))], breaks: [range(H(12), H(13))] }],
      }),
    );
    expect(error.code).toBe('VALIDATION');
    expect(error.fields).toEqual({ 'days.0.breaks.0': th.schedule.errors.breakOutsideShift });
    expect(await rowsOf(workingHours, A.unlinkedStaffId)).toHaveLength(5);
  });

  it("another shop's provider is NOT_FOUND and nothing is written", async () => {
    expect(
      (await appError(saveStaffSchedule(ownerA, { staffId: B.unlinkedStaffId, days: week }))).code,
    ).toBe('NOT_FOUND');
    expect(await rowsOf(workingHours, B.unlinkedStaffId)).toEqual([]);
    expect((await appError(getStaffSchedule(ownerA, B.unlinkedStaffId))).code).toBe('NOT_FOUND');
    expect((await appError(getStaffSchedule(ownerA, 'not-a-uuid'))).code).toBe('NOT_FOUND');
  });
});

describe('copyStaffSchedule', () => {
  it("replaces each target's week with the source's saved week", async () => {
    await saveStaffSchedule(ownerA, { staffId: A.unlinkedStaffId, days: [...week, saturday] });
    await saveStaffSchedule(ownerA, {
      staffId: A.linkedStaffId,
      days: [{ weekday: 7, shifts: [range(H(8), H(10))], breaks: [] }],
    });

    const result = await copyStaffSchedule(ownerA, {
      fromStaffId: A.unlinkedStaffId,
      toStaffIds: [A.linkedStaffId],
    });

    expect(result).toEqual({ copied: 1 });
    expect(await rowsOf(workingHours, A.linkedStaffId)).toEqual(
      await rowsOf(workingHours, A.unlinkedStaffId),
    );
    expect(await rowsOf(staffBreaks, A.linkedStaffId)).toEqual(
      await rowsOf(staffBreaks, A.unlinkedStaffId),
    );
  });

  it('refuses a target of another shop and changes nothing', async () => {
    await saveStaffSchedule(ownerA, { staffId: A.unlinkedStaffId, days: week });
    const error = await appError(
      copyStaffSchedule(ownerA, {
        fromStaffId: A.unlinkedStaffId,
        toStaffIds: [A.linkedStaffId, B.unlinkedStaffId],
      }),
    );
    expect(error.code).toBe('NOT_FOUND');
    expect(await rowsOf(workingHours, A.linkedStaffId)).toEqual([]);
    expect(await rowsOf(workingHours, B.unlinkedStaffId)).toEqual([]);
  });

  it('refuses the source as its own target', async () => {
    const error = await appError(
      copyStaffSchedule(ownerA, { fromStaffId: A.linkedStaffId, toStaffIds: [A.linkedStaffId] }),
    );
    expect(error.fields).toEqual({ toStaffIds: th.schedule.errors.sameStaff });
  });
});

describe('time off (T2.5, US-08)', () => {
  it('adds whole-shop and per-provider days off, lists current ones, deletes', async () => {
    const shop = await createTimeOff(ownerA, {
      staffId: null,
      startDate: '2026-12-31',
      endDate: '2027-01-01',
      reason: 'ปีใหม่',
    });
    const leave = await createTimeOff(ownerA, {
      staffId: A.unlinkedStaffId,
      startDate: '2026-12-05',
      endDate: '2026-12-05',
    });
    await createTimeOff(ownerA, { staffId: null, startDate: '2026-11-01', endDate: '2026-11-02' });

    const list = await listTimeOff(ownerA, { fromDate: '2026-12-01' });
    expect(list.entries).toEqual([
      {
        id: leave.id,
        staffId: A.unlinkedStaffId,
        staffName: 'No-login barber sched-svc-a',
        startDate: '2026-12-05',
        endDate: '2026-12-05',
        reason: null,
      },
      {
        id: shop.id,
        staffId: null,
        staffName: null,
        startDate: '2026-12-31',
        endDate: '2027-01-01',
        reason: 'ปีใหม่',
      },
    ]);
    expect(list.staff.map((s) => s.id).sort()).toEqual([A.linkedStaffId, A.unlinkedStaffId].sort());

    await deleteTimeOff(ownerA, { timeOffId: leave.id });
    expect(
      (await listTimeOff(ownerA, { fromDate: '2026-12-01' })).entries.map((e) => e.id),
    ).toEqual([shop.id]);
  });

  it('refuses an end date before the start date and writes nothing', async () => {
    const error = await appError(
      createTimeOff(ownerA, { staffId: null, startDate: '2026-12-10', endDate: '2026-12-09' }),
    );
    expect(error.fields).toEqual({ endDate: th.timeOff.errors.endBeforeStart });
    expect(await system.db.select().from(timeOff)).toEqual([]);
  });

  it('refuses a provider of another shop (composite FK)', async () => {
    const error = await appError(
      createTimeOff(ownerA, {
        staffId: B.unlinkedStaffId,
        startDate: '2026-12-10',
        endDate: '2026-12-10',
      }),
    );
    expect(error.code).toBe('VALIDATION');
    expect(error.fields).toEqual({ staffId: th.timeOff.errors.staffNotFound });
    expect(await system.db.select().from(timeOff)).toEqual([]);
  });

  it("deleting another shop's day off is NOT_FOUND and keeps it", async () => {
    const ownerB: TenantContext = { tenantId: B.tenantId, userId: B.ownerUserId, role: 'owner' };
    const theirs = await createTimeOff(ownerB, {
      staffId: null,
      startDate: '2026-12-10',
      endDate: '2026-12-10',
    });
    expect((await appError(deleteTimeOff(ownerA, { timeOffId: theirs.id }))).code).toBe(
      'NOT_FOUND',
    );
    expect(await system.db.select().from(timeOff)).toHaveLength(1);
  });
});
