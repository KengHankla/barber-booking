import { sql } from 'drizzle-orm';
import { check, date, foreignKey, index, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { id, timestamps } from './_columns';
import { staff } from './staff';
import { tenants } from './tenants';

/**
 * Days off (US-08): shop-local dates, inclusive. `staff_id` NULL = the whole shop is closed.
 * The composite FK is MATCH SIMPLE (default), so whole-shop rows are not checked against staff.
 */
export const timeOff = pgTable(
  'time_off',
  {
    id: id(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    staffId: uuid('staff_id'),
    startDate: date('start_date', { mode: 'string' }).notNull(),
    endDate: date('end_date', { mode: 'string' }).notNull(),
    reason: text('reason'),
    ...timestamps,
  },
  (t) => [
    unique('time_off_tenant_id_id_key').on(t.tenantId, t.id),
    foreignKey({
      name: 'time_off_staff_fk',
      columns: [t.tenantId, t.staffId],
      foreignColumns: [staff.tenantId, staff.id],
    }).onDelete('cascade'),
    index('time_off_tenant_dates_idx').on(t.tenantId, t.startDate, t.endDate),
    check('time_off_dates_check', sql`${t.endDate} >= ${t.startDate}`),
  ],
);

export type TimeOff = typeof timeOff.$inferSelect;
export type NewTimeOff = typeof timeOff.$inferInsert;
