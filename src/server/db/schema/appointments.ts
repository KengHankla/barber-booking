import { sql } from 'drizzle-orm';
import {
  char,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { citext, id, timestamps } from './_columns';
import { services } from './services';
import { staff } from './staff';
import { tenants } from './tenants';
import { users } from './users';

export const APPOINTMENT_STATUSES = [
  'pending_payment',
  'confirmed',
  'completed',
  'no_show',
  'cancelled',
  'expired',
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const appointments = pgTable(
  'appointments',
  {
    id: id(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    referenceCode: text('reference_code').notNull(),
    serviceId: uuid('service_id').notNull(),
    staffId: uuid('staff_id').notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    status: text('status').$type<AppointmentStatus>().notNull(),
    holdExpiresAt: timestamp('hold_expires_at', { withTimezone: true }),
    serviceName: text('service_name').notNull(),
    durationMinutes: integer('duration_minutes').notNull(),
    priceMinor: integer('price_minor').notNull(),
    depositMinor: integer('deposit_minor').notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    customerName: text('customer_name').notNull(),
    customerEmail: citext('customer_email'),
    customerPhone: text('customer_phone'),
    customerTimezone: text('customer_timezone'),
    source: text('source').notNull(),
    createdBy: uuid('created_by').references(() => users.id),
    linkVersion: integer('link_version').notNull().default(0),
    idempotencyKey: text('idempotency_key'),
    ...timestamps,
  },
  (t) => [
    unique('appointments_tenant_id_id_key').on(t.tenantId, t.id),
    unique('appointments_tenant_reference_code_key').on(t.tenantId, t.referenceCode),
    foreignKey({
      name: 'appointments_staff_fk',
      columns: [t.tenantId, t.staffId],
      foreignColumns: [staff.tenantId, staff.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'appointments_service_fk',
      columns: [t.tenantId, t.serviceId],
      foreignColumns: [services.tenantId, services.id],
    }).onDelete('restrict'),
    uniqueIndex('appointments_tenant_idempotency_key')
      .on(t.tenantId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    index('appointments_tenant_starts_at_idx').on(t.tenantId, t.startsAt),
    index('appointments_tenant_staff_starts_at_idx').on(t.tenantId, t.staffId, t.startsAt),
    index('appointments_hold_expires_at_idx')
      .on(t.holdExpiresAt)
      .where(sql`${t.status} = 'pending_payment'`),
    check('appointments_ends_after_starts_check', sql`${t.endsAt} > ${t.startsAt}`),
    check(
      'appointments_pending_hold_check',
      sql`${t.status} <> 'pending_payment' or ${t.holdExpiresAt} is not null`,
    ),
    check(
      'appointments_online_email_check',
      sql`${t.source} <> 'online' or ${t.customerEmail} is not null`,
    ),
    check(
      'appointments_manual_phone_check',
      sql`${t.source} <> 'manual' or ${t.customerPhone} is not null`,
    ),
    check(
      'appointments_manual_status_check',
      sql`${t.source} <> 'manual' or ${t.status} <> 'pending_payment'`,
    ),
    check('appointments_source_check', sql`${t.source} in ('online', 'manual')`),
    check(
      'appointments_status_check',
      sql`${t.status} in ('pending_payment', 'confirmed', 'completed', 'no_show', 'cancelled', 'expired')`,
    ),
    // PostgreSQL-only exclusion constraint is defined in custom migration 0005.
  ],
);

export type Appointment = typeof appointments.$inferSelect;
export type NewAppointment = typeof appointments.$inferInsert;
