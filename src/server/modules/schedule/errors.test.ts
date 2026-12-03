import { describe, expect, it } from 'vitest';
import { th } from '@/i18n/th';
import { isAppError } from '@/lib/errors';
import { mapScheduleWriteError } from './errors';

/** Shape of a postgres.js error wrapped by Drizzle (cause chain), as getPgError reads it. */
const pgError = (code: string, constraint: string) => ({
  message: 'Failed query',
  cause: { code, constraint_name: constraint },
});

describe('mapScheduleWriteError', () => {
  it.each([
    ['23P01', 'working_hours_no_overlap'],
    ['23P01', 'staff_breaks_no_overlap'],
    ['23514', 'working_hours_minutes_check'],
  ])('maps %s on %s to a Thai VALIDATION error', (code, constraint) => {
    let thrown: unknown;
    try {
      mapScheduleWriteError(pgError(code, constraint));
    } catch (error) {
      thrown = error;
    }
    expect(isAppError(thrown, 'VALIDATION')).toBe(true);
    expect((thrown as Error).message).toBe(th.schedule.errors.overlapDb);
  });

  it('rethrows anything else unchanged', () => {
    const other = pgError('23503', 'working_hours_staff_fk');
    expect(() => mapScheduleWriteError(other)).toThrow(expect.objectContaining(other));
  });
});
