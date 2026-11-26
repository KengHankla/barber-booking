import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { id, timestamps, type MemberRole } from './_columns';
import { tenants } from './tenants';
import { users } from './users';

/**
 * User <-> tenant with a role. The "at least one owner" rule is enforced in the service inside a
 * transaction that locks the tenant row (schema.md, memberships).
 */
export const memberships = pgTable(
  'memberships',
  {
    id: id(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    role: text('role').$type<MemberRole>().notNull(),
    ...timestamps,
  },
  (t) => [
    unique('memberships_tenant_id_id_key').on(t.tenantId, t.id),
    // Also the target of the composite FK staff(tenant_id, user_id), migration 0002.
    unique('memberships_tenant_id_user_id_key').on(t.tenantId, t.userId),
    index('memberships_user_id_idx').on(t.userId),
    check('memberships_role_check', sql`${t.role} in ('owner', 'staff')`),
  ],
);

export type Membership = typeof memberships.$inferSelect;
export type NewMembership = typeof memberships.$inferInsert;
