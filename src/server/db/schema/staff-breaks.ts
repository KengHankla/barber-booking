import { weeklyRangeTable } from './_weekly-range';

/**
 * Weekly breaks (US-07). "A break lies inside a shift" spans rows, so the service checks it and
 * the slot engine always subtracts breaks anyway (schema.md staff_breaks).
 */
export const staffBreaks = weeklyRangeTable('staff_breaks');

export type StaffBreak = typeof staffBreaks.$inferSelect;
export type NewStaffBreak = typeof staffBreaks.$inferInsert;
