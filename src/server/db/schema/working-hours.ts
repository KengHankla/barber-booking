import { weeklyRangeTable } from './_weekly-range';

/** Weekly working hours (US-07). Several rows per day = split shift; no row = closed. */
export const workingHours = weeklyRangeTable('working_hours');

export type WorkingHours = typeof workingHours.$inferSelect;
export type NewWorkingHours = typeof workingHours.$inferInsert;
