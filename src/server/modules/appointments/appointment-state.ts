export const APPOINTMENT_STATES = [
  'pending_payment',
  'confirmed',
  'completed',
  'no_show',
  'cancelled',
  'expired',
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATES)[number];

const transitions: Record<AppointmentStatus, readonly AppointmentStatus[]> = {
  pending_payment: ['confirmed', 'expired', 'cancelled'],
  confirmed: ['completed', 'no_show', 'cancelled'],
  completed: [],
  no_show: [],
  cancelled: [],
  expired: ['confirmed'],
};

/** Pure state-machine predicate (docs/schema.md). Same-state updates are not transitions. */
export function canTransition(from: AppointmentStatus, to: AppointmentStatus): boolean {
  return APPOINTMENT_STATES.includes(from) && transitions[from].includes(to);
}
