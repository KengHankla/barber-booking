import { sql } from 'drizzle-orm';
import { boolean, integer, pgTable, text, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { id, timestamps } from './_columns';
import { tenants } from './tenants';

/**
 * Service providers (who can be booked). Separate from users: a provider may have no login
 * (`user_id` NULL, decisions.md round 2). `appointments.staff_id` will always point here.
 *
 * The composite FK (tenant_id, user_id) -> memberships(tenant_id, user_id)
 * ON DELETE SET NULL (user_id) lives in custom migration 0002 because Drizzle cannot express a
 * column list for SET NULL. Removing a member keeps the provider and its appointment history.
 */
export const staff = pgTable(
  'staff',
  {
    id: id(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    userId: uuid('user_id'),
    displayName: text('display_name').notNull(),
    active: boolean('active').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps,
  },
  (t) => [
    unique('staff_tenant_id_id_key').on(t.tenantId, t.id),
    // One login account maps to at most one provider per shop, so ctx.staffId is unambiguous.
    uniqueIndex('staff_tenant_id_user_id_key')
      .on(t.tenantId, t.userId)
      .where(sql`${t.userId} is not null`),
  ],
);

export type Staff = typeof staff.$inferSelect;
export type NewStaff = typeof staff.$inferInsert;
