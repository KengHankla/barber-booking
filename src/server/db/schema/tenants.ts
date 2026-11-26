import { sql } from 'drizzle-orm';
import { char, check, pgTable, text, unique } from 'drizzle-orm/pg-core';
import { citext, id, timestamps } from './_columns';

/**
 * A shop. RLS: a tenant sees only its own row (`id = app.tenant_id`), migration 0002.
 * Booking time policy is NOT stored here (architecture.md section 10.1).
 */
export const tenants = pgTable(
  'tenants',
  {
    id: id(),
    /** Reserved words are checked in the app (single constant + test), not here. */
    slug: citext('slug').notNull(),
    name: text('name').notNull(),
    /** IANA zone, validated against Intl.supportedValuesOf('timeZone') when saved. */
    timezone: text('timezone').notNull(),
    currency: char('currency', { length: 3 }).notNull().default('THB'),
    ...timestamps,
  },
  (t) => [
    unique('tenants_slug_key').on(t.slug),
    check('tenants_slug_format', sql`${t.slug}::text ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'`),
    check('tenants_currency_format', sql`${t.currency} ~ '^[A-Z]{3}$'`),
  ],
);

export type Tenant = typeof tenants.$inferSelect;
export type NewTenant = typeof tenants.$inferInsert;
