import { sql } from 'drizzle-orm';
import { check, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { citext, id, timestamps, type MemberRole } from './_columns';
import { tenants } from './tenants';
import { users } from './users';

/**
 * Staff invitations. The link is `{id}.{hmac}` (ADR-0006); no token is stored.
 * Accepting is a conditional UPDATE (accepted_at IS NULL AND revoked_at IS NULL AND
 * expires_at > now()) that must affect exactly 1 row (system client, no tenant context yet).
 */
export const invitations = pgTable(
  'invitations',
  {
    id: id(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    email: citext('email').notNull(),
    role: text('role').$type<MemberRole>().notNull(),
    invitedBy: uuid('invited_by')
      .notNull()
      .references(() => users.id),
    /** Default 7 days, set by the service. */
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    unique('invitations_tenant_id_id_key').on(t.tenantId, t.id),
    // One open invitation per email per shop: revoke before re-inviting.
    uniqueIndex('invitations_open_email_key')
      .on(t.tenantId, t.email)
      .where(sql`${t.acceptedAt} is null and ${t.revokedAt} is null`),
    check('invitations_role_check', sql`${t.role} in ('owner', 'staff')`),
  ],
);

export type Invitation = typeof invitations.$inferSelect;
export type NewInvitation = typeof invitations.$inferInsert;
