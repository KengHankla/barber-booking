import { th } from '@/i18n/th';
import { AppError } from '@/lib/errors';
import { isPgError, PG_ERROR } from '@/server/db/errors';

/**
 * DB refusals of working_hours / staff_breaks writes -> Thai message. The EXCLUDE (23P01) and
 * CHECK (23514) constraints of migration 0004 are a backstop: validation.ts catches overlaps and
 * bad ranges first, so reaching this means a concurrent edit or stale data.
 */
export function mapScheduleWriteError(error: unknown): never {
  if (
    isPgError(error, PG_ERROR.EXCLUSION_VIOLATION) ||
    isPgError(error, PG_ERROR.CHECK_VIOLATION)
  ) {
    throw new AppError('VALIDATION', th.schedule.errors.overlapDb, { cause: error });
  }
  throw error;
}
