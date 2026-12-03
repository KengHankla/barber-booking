import { sql } from 'drizzle-orm';
import { boolean, check, integer, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { id, timestamps } from './_columns';
import { tenants } from './tenants';

/**
 * What a shop sells (US-05). Never deleted once used: closing a service sets `active = false`.
 * Money is integer minor units (schema.md section 1); `deposit_minor = 0` means no deposit.
 */
export const services = pgTable(
  'services',
  {
    id: id(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    name: text('name').notNull(),
    durationMinutes: integer('duration_minutes').notNull(),
    priceMinor: integer('price_minor').notNull(),
    depositMinor: integer('deposit_minor').notNull().default(0),
    active: boolean('active').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps,
  },
  (t) => [
    unique('services_tenant_id_id_key').on(t.tenantId, t.id),
    check('services_duration_check', sql`${t.durationMinutes} between 5 and 480`),
    check('services_price_check', sql`${t.priceMinor} >= 0`),
    check(
      'services_deposit_check',
      sql`${t.depositMinor} >= 0 and ${t.depositMinor} <= ${t.priceMinor}`,
    ),
  ],
);

export type Service = typeof services.$inferSelect;
export type NewService = typeof services.$inferInsert;
