import { parseBookingEnv, type BookingEnv } from '@/lib/env';

/**
 * Booking time policy (architecture.md section 10.1, decisions.md round 2): one set of values for
 * the whole system in the MVP, from optional BOOKING_* env vars (defaults and ranges in
 * src/lib/env.ts).
 *
 * The single place to read it. Domain code (slot engine, isSlotBookable, cancel rules) never
 * imports this module's values: services call `getBookingPolicy` once per operation and pass the
 * policy down (ESLint allows only `import type` from pure domain files).
 */
export interface BookingPolicy {
  /** How long a pending-payment hold keeps the slot. */
  readonly holdMinutes: number;
  /** Reminder email this many hours before the start. */
  readonly reminderHoursBefore: number;
  /** Free cancellation until this many hours before the start (inclusive, decisions round 5). */
  readonly cancelDeadlineHours: number;
  /** Earliest bookable start = now + this. */
  readonly minNoticeMinutes: number;
  /** Latest bookable local date = today (shop zone) + this many days. */
  readonly maxAdvanceDays: number;
  /** Slot starts are multiples of this from local 00:00. */
  readonly slotStepMinutes: number;
}

export function bookingPolicyFromEnv(env: BookingEnv): BookingPolicy {
  return Object.freeze({
    holdMinutes: env.BOOKING_HOLD_MINUTES,
    reminderHoursBefore: env.BOOKING_REMINDER_HOURS_BEFORE,
    cancelDeadlineHours: env.BOOKING_CANCEL_DEADLINE_HOURS,
    minNoticeMinutes: env.BOOKING_MIN_NOTICE_MINUTES,
    maxAdvanceDays: env.BOOKING_MAX_ADVANCE_DAYS,
    slotStepMinutes: env.BOOKING_SLOT_STEP_MINUTES,
  });
}

let cached: BookingPolicy | undefined;

/**
 * Policy for a shop. MVP ignores `tenantId` (system-wide values) but takes it, and is async, so a
 * later per-shop override (table `tenant_booking_policies`, schema.md section 7) needs no change
 * in callers. `source` is for tests; the default reads process.env once and caches.
 */
export async function getBookingPolicy(
  _tenantId: string,
  source?: Record<string, string | undefined>,
): Promise<BookingPolicy> {
  if (source) return bookingPolicyFromEnv(parseBookingEnv(source));
  cached ??= bookingPolicyFromEnv(parseBookingEnv(process.env));
  return cached;
}
