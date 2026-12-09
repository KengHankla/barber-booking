import { and, eq, gt, or } from 'drizzle-orm';
import { appointments } from '@/server/db/schema';

/** The SQL predicate for active bookings, including appointments already in progress. */
export function occupiesUpcomingSlot(now: Date) {
  return and(
    gt(appointments.endsAt, now),
    or(
      eq(appointments.status, 'confirmed'),
      and(eq(appointments.status, 'pending_payment'), gt(appointments.holdExpiresAt, now)),
    ),
  );
}
