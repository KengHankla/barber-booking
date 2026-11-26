import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  smallint,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, timestamps } from './_columns';
import { staff } from './staff';
import { tenants } from './tenants';

/**
 * Weekly wall-clock ranges of a provider (ADR-0004): ISO weekday (1 = Monday ... 7 = Sunday) and
 * minutes from local 00:00, `0 <= start < end <= 1440`. Shared by working_hours and staff_breaks.
 * The "no overlap per provider and weekday" EXCLUDE constraint lives in custom migration 0004
 * (Drizzle cannot express it).
 */
export function weeklyRangeTable<N extends string>(name: N) {
  return pgTable(
    name,
    {
      id: id(),
      tenantId: uuid('tenant_id')
        .notNull()
        .references(() => tenants.id),
      staffId: uuid('staff_id').notNull(),
      weekday: smallint('weekday').notNull(),
      startMinute: integer('start_minute').notNull(),
      endMinute: integer('end_minute').notNull(),
      ...timestamps,
    },
    (t) => [
      unique(`${name}_tenant_id_id_key`).on(t.tenantId, t.id),
      foreignKey({
        name: `${name}_staff_fk`,
        columns: [t.tenantId, t.staffId],
        foreignColumns: [staff.tenantId, staff.id],
      }).onDelete('cascade'),
      index(`${name}_tenant_staff_idx`).on(t.tenantId, t.staffId),
      check(`${name}_weekday_check`, sql`${t.weekday} between 1 and 7`),
      check(
        `${name}_minutes_check`,
        sql`0 <= ${t.startMinute} and ${t.startMinute} < ${t.endMinute} and ${t.endMinute} <= 1440`,
      ),
    ],
  );
}
