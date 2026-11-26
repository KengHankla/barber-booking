import type { TenantContext } from '@/server/modules/_shared/context';

/**
 * RBAC policy (architecture.md section 6), a pure function: `can(ctx, action, resource?)`.
 *
 * Role comes from the membership row loaded per request (never from the JWT). Row-level scoping
 * of lists ("staff sees only their appointments") is done in queries via `scopeAppointments`;
 * this function answers the entry-point question and the per-resource question.
 */

export const ACTIONS = [
  'settings.manage',
  'catalog.manage',
  'schedule.manage',
  'members.manage',
  'appointments.view',
  'appointments.updateStatus',
  'appointments.create',
  'customers.viewContact',
  'reports.view',
  'jobs.view',
  'payments.viewAmounts',
  'payments.markRefunded',
] as const;

export type Action = (typeof ACTIONS)[number];

/**
 * Actions on appointments that staff may perform on their own appointments only
 * (`appointment.staff_id = ctx.staffId`; for create: the target staffId).
 */
export const APPOINTMENT_ACTIONS = [
  'appointments.view',
  'appointments.updateStatus',
  'appointments.create',
  'customers.viewContact',
] as const satisfies readonly Action[];

type AppointmentAction = (typeof APPOINTMENT_ACTIONS)[number];

/** The appointment being acted on (or, for create, the provider it is for). */
export interface AppointmentResource {
  staffId: string;
}

export type PolicyContext = Pick<TenantContext, 'tenantId' | 'userId' | 'role' | 'staffId'>;

const isAppointmentAction = (action: Action): action is AppointmentAction =>
  (APPOINTMENT_ACTIONS as readonly Action[]).includes(action);

export function can(ctx: PolicyContext, action: Action, resource?: AppointmentResource): boolean {
  switch (ctx.role) {
    case 'owner':
      return true;
    case 'staff': {
      if (!isAppointmentAction(action)) return false;
      // Not linked to a provider row: no appointment is "theirs" (fail closed).
      if (!ctx.staffId) return false;
      return resource === undefined || resource.staffId === ctx.staffId;
    }
    default:
      return false;
  }
}
