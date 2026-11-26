import { foreignKey, pgTable, primaryKey, timestamp, uuid } from 'drizzle-orm/pg-core';
import { services } from './services';
import { staff } from './staff';
import { tenants } from './tenants';

/**
 * Which provider can do which service (US-06). Composite FKs (tenant_id, x_id) guarantee both
 * sides belong to the same shop (schema.md section 1).
 */
export const staffServices = pgTable(
  'staff_services',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    staffId: uuid('staff_id').notNull(),
    serviceId: uuid('service_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'staff_services_pkey', columns: [t.staffId, t.serviceId] }),
    foreignKey({
      name: 'staff_services_staff_fk',
      columns: [t.tenantId, t.staffId],
      foreignColumns: [staff.tenantId, staff.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'staff_services_service_fk',
      columns: [t.tenantId, t.serviceId],
      foreignColumns: [services.tenantId, services.id],
    }).onDelete('cascade'),
  ],
);

export type StaffService = typeof staffServices.$inferSelect;
export type NewStaffService = typeof staffServices.$inferInsert;
