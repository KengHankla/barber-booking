import { check, foreignKey, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { id } from './_columns';
import { appointments, type AppointmentStatus } from './appointments';
import { tenants } from './tenants';
import { users } from './users';

export const appointmentStatusEvents = pgTable(
  'appointment_status_events',
  {
    id: id(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    appointmentId: uuid('appointment_id').notNull(),
    fromStatus: text('from_status').$type<AppointmentStatus>(),
    toStatus: text('to_status').$type<AppointmentStatus>().notNull(),
    actorType: text('actor_type').notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('appointment_status_events_appointment_created_idx').on(t.appointmentId, t.createdAt),
    foreignKey({
      name: 'appointment_status_events_tenant_appointment_fk',
      columns: [t.tenantId, t.appointmentId],
      foreignColumns: [appointments.tenantId, appointments.id],
    }).onDelete('restrict'),
    check(
      'appointment_status_events_from_status_check',
      sql`${t.fromStatus} is null or ${t.fromStatus} in ('pending_payment', 'confirmed', 'completed', 'no_show', 'cancelled', 'expired')`,
    ),
    check(
      'appointment_status_events_to_status_check',
      sql`${t.toStatus} in ('pending_payment', 'confirmed', 'completed', 'no_show', 'cancelled', 'expired')`,
    ),
    check(
      'appointment_status_events_actor_type_check',
      sql`${t.actorType} in ('customer', 'user', 'system')`,
    ),
  ],
);

export type AppointmentStatusEvent = typeof appointmentStatusEvents.$inferSelect;
export type NewAppointmentStatusEvent = typeof appointmentStatusEvents.$inferInsert;
