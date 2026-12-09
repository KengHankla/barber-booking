import { asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { AppError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { staff, staffBreaks, workingHours } from '@/server/db/schema';
import { withTenant, type TenantTx } from '@/server/db/tenant';
import type { TenantContext } from '@/server/modules/_shared/context';
import { parseInput } from '@/server/modules/_shared/parse';
import { mapScheduleWriteError } from './errors';
import { selectStaffOptions, type StaffOption } from './queries';
import { copyScheduleSchema, saveScheduleSchema, type WeeklySchedule } from './schema';
import type { DaySchedule, TimeRange } from './validation';

/**
 * Schedule module entry point (US-07 weekly hours and breaks, T2.4; US-08 days off, T2.5).
 * Callers (tenantAction / requireTenantPermission) have already checked `schedule.manage`.
 * A provider's week is saved as a whole: delete + insert in one transaction, after locking the
 * provider row so two saves for one provider run one after the other.
 */

export {
  createTimeOff,
  deleteTimeOff,
  listTimeOff,
  type TimeOffEntry,
  type TimeOffList,
} from './time-off';
export type { DaySchedule, TimeRange } from './validation';
export type { TimeOffConflict } from './conflicts';
export type { StaffOption } from './queries';

export interface StaffSchedule {
  staff: StaffOption;
  /** Always 7 entries, Monday (1) to Sunday (7); a day without shifts is closed. */
  days: DaySchedule[];
  /** Every provider of the shop, for the picker and the copy targets. */
  allStaff: StaffOption[];
}

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
/** Providers for the schedule pages (the /hours entry picks the first one). */
export function listScheduleStaff(ctx: TenantContext): Promise<StaffOption[]> {
  return withTenant(ctx, selectStaffOptions);
}

async function loadWeek(tx: TenantTx, staffId: string): Promise<DaySchedule[]> {
  const select = (table: typeof workingHours | typeof staffBreaks) =>
    tx
      .select({
        weekday: table.weekday,
        startMinute: table.startMinute,
        endMinute: table.endMinute,
      })
      .from(table)
      .where(eq(table.staffId, staffId))
      .orderBy(asc(table.weekday), asc(table.startMinute));
  const [shifts, breaks] = [await select(workingHours), await select(staffBreaks)];
  const of = (rows: { weekday: number; startMinute: number; endMinute: number }[], d: number) =>
    rows
      .filter((r) => r.weekday === d)
      .map(({ startMinute, endMinute }): TimeRange => ({ startMinute, endMinute }));
  return WEEKDAYS.map((weekday) => ({
    weekday,
    shifts: of(shifts, weekday),
    breaks: of(breaks, weekday),
  }));
}

/** Locks the provider rows; NOT_FOUND unless every id is a provider of this shop. */
async function lockStaff(tx: TenantTx, staffIds: string[]): Promise<void> {
  const rows = await tx
    .select({ id: staff.id })
    .from(staff)
    .where(inArray(staff.id, staffIds))
    .orderBy(asc(staff.id))
    .for('update');
  if (rows.length !== new Set(staffIds).size) throw new AppError('NOT_FOUND');
}

async function replaceWeek(
  tx: TenantTx,
  tenantId: string,
  staffId: string,
  days: WeeklySchedule,
): Promise<void> {
  await tx.delete(workingHours).where(eq(workingHours.staffId, staffId));
  await tx.delete(staffBreaks).where(eq(staffBreaks.staffId, staffId));
  const rows = (kind: 'shifts' | 'breaks') =>
    days.flatMap((day) =>
      day[kind].map((r) => ({
        tenantId,
        staffId,
        weekday: day.weekday,
        startMinute: r.startMinute,
        endMinute: r.endMinute,
      })),
    );
  const shifts = rows('shifts');
  const breaks = rows('breaks');
  if (shifts.length > 0) await tx.insert(workingHours).values(shifts);
  if (breaks.length > 0) await tx.insert(staffBreaks).values(breaks);
}

export async function getStaffSchedule(
  ctx: TenantContext,
  staffId: string,
): Promise<StaffSchedule> {
  // Path parameter: anything that is not a UUID cannot be a provider (404, not 422).
  if (!z.uuid().safeParse(staffId).success) throw new AppError('NOT_FOUND');
  return withTenant(ctx, async (tx) => {
    const allStaff = await selectStaffOptions(tx);
    const current = allStaff.find((s) => s.id === staffId);
    if (!current) throw new AppError('NOT_FOUND');
    return { staff: current, days: await loadWeek(tx, staffId), allStaff };
  });
}

export async function saveStaffSchedule(ctx: TenantContext, raw: unknown): Promise<void> {
  const { staffId, days } = parseInput(saveScheduleSchema, raw);
  try {
    await withTenant(ctx, async (tx) => {
      await lockStaff(tx, [staffId]);
      await replaceWeek(tx, ctx.tenantId, staffId, days);
    });
  } catch (error) {
    mapScheduleWriteError(error);
  }
  logger.info({ tenantId: ctx.tenantId, staffId, event: 'schedule.saved' });
}

/** Copies the source's SAVED week to each target, replacing theirs. All or nothing. */
export async function copyStaffSchedule(
  ctx: TenantContext,
  raw: unknown,
): Promise<{ copied: number }> {
  const { fromStaffId, toStaffIds } = parseInput(copyScheduleSchema, raw);
  try {
    await withTenant(ctx, async (tx) => {
      await lockStaff(tx, [fromStaffId, ...toStaffIds]);
      const week = await loadWeek(tx, fromStaffId);
      for (const staffId of toStaffIds) await replaceWeek(tx, ctx.tenantId, staffId, week);
    });
  } catch (error) {
    mapScheduleWriteError(error);
  }
  logger.info({
    tenantId: ctx.tenantId,
    fromStaffId,
    count: toStaffIds.length,
    event: 'schedule.copied',
  });
  return { copied: toStaffIds.length };
}
