import { and, asc, eq, gte } from 'drizzle-orm';
import { th } from '@/i18n/th';
import { AppError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import type { LocalDate } from '@/lib/time';
import { isPgError, PG_ERROR } from '@/server/db/errors';
import { staff, timeOff } from '@/server/db/schema';
import { withTenant } from '@/server/db/tenant';
import type { TenantContext } from '@/server/modules/_shared/context';
import { parseInput } from '@/server/modules/_shared/parse';
import { createTimeOffSchema, deleteTimeOffSchema } from './schema';
import { selectStaffOptions, type StaffOption } from './queries';

/**
 * Days off (US-08, T2.5): whole shop (`staff_id` NULL) or one provider, shop-local dates,
 * inclusive. Warning about appointments that clash comes with T3.7 (conflicts.ts).
 */

export interface TimeOffEntry {
  id: string;
  /** null = the whole shop. */
  staffId: string | null;
  staffName: string | null;
  startDate: LocalDate;
  endDate: LocalDate;
  reason: string | null;
}

export interface TimeOffList {
  entries: TimeOffEntry[];
  staff: StaffOption[];
}

/** Days off that end on or after `fromDate` (the shop's today), soonest first. */
export async function listTimeOff(
  ctx: TenantContext,
  { fromDate }: { fromDate: LocalDate },
): Promise<TimeOffList> {
  return withTenant(ctx, async (tx) => {
    const entries = await tx
      .select({
        id: timeOff.id,
        staffId: timeOff.staffId,
        staffName: staff.displayName,
        startDate: timeOff.startDate,
        endDate: timeOff.endDate,
        reason: timeOff.reason,
      })
      .from(timeOff)
      .leftJoin(staff, and(eq(staff.tenantId, timeOff.tenantId), eq(staff.id, timeOff.staffId)))
      .where(gte(timeOff.endDate, fromDate))
      .orderBy(asc(timeOff.startDate), asc(timeOff.endDate), asc(timeOff.id));
    return { entries, staff: await selectStaffOptions(tx) };
  });
}

export async function createTimeOff(ctx: TenantContext, raw: unknown): Promise<{ id: string }> {
  const input = parseInput(createTimeOffSchema, raw);
  try {
    const [row] = await withTenant(ctx, (tx) =>
      tx
        .insert(timeOff)
        .values({
          tenantId: ctx.tenantId,
          staffId: input.staffId,
          startDate: input.startDate,
          endDate: input.endDate,
          reason: input.reason ? input.reason : null,
        })
        .returning({ id: timeOff.id }),
    );
    logger.info({ tenantId: ctx.tenantId, timeOffId: row!.id, event: 'schedule.timeOff.created' });
    return { id: row!.id };
  } catch (error) {
    // Composite FK (tenant_id, staff_id): a provider of another shop (or none) is refused.
    if (isPgError(error, PG_ERROR.FOREIGN_KEY_VIOLATION, 'time_off_staff_fk')) {
      throw new AppError('VALIDATION', undefined, {
        fields: { staffId: th.timeOff.errors.staffNotFound },
        cause: error,
      });
    }
    throw error;
  }
}

export async function deleteTimeOff(ctx: TenantContext, raw: unknown): Promise<void> {
  const { timeOffId } = parseInput(deleteTimeOffSchema, raw);
  const [row] = await withTenant(ctx, (tx) =>
    tx.delete(timeOff).where(eq(timeOff.id, timeOffId)).returning({ id: timeOff.id }),
  );
  if (!row) throw new AppError('NOT_FOUND');
  logger.info({ tenantId: ctx.tenantId, timeOffId, event: 'schedule.timeOff.deleted' });
}
