import type { LocalDate } from '@/lib/time';
import type { BookingPolicy } from '@/server/config/booking-policy';

/**
 * Inputs and outputs of the slot engine (slots.ts). Plain data, no DB types: the availability
 * service (T2.9) maps rows to these, so the engine stays pure and testable.
 */

/** Weekly wall-clock range (working_hours / staff_breaks row). */
export interface WeeklyRange {
  staffId: string;
  /** ISO weekday 1 = Monday ... 7 = Sunday. */
  weekday: number;
  /** Minutes from local 00:00, `0 <= start < end <= 1440`. */
  startMinute: number;
  endMinute: number;
}

/** time_off row: shop-local dates, inclusive. `staffId` null = the whole shop is closed. */
export interface TimeOffRange {
  staffId: string | null;
  startDate: LocalDate;
  endDate: LocalDate;
}

/** Appointment statuses (schema.md appointments). */
export type AppointmentStatus =
  'pending_payment' | 'confirmed' | 'completed' | 'no_show' | 'cancelled' | 'expired';

/** An existing appointment of a provider; the engine decides whether it occupies time. */
export interface OccupiedInterval {
  staffId: string;
  startsAt: Date;
  endsAt: Date;
  status: AppointmentStatus;
  /** Set for `pending_payment`; a hold with `holdExpiresAt <= now` no longer occupies. */
  holdExpiresAt: Date | null;
}

/** A bookable start for one provider. Instants (UTC); the API sends them as ISO strings. */
export interface Slot {
  staffId: string;
  startsAt: Date;
  endsAt: Date;
}

export interface StaffSlots {
  staffId: string;
  slots: Slot[];
}

export interface ComputeSlotsInput {
  /** The shop-local day to compute (`YYYY-MM-DD`). */
  date: LocalDate;
  /** Only the zone matters to the engine; time values come from `policy`. */
  tenant: { timezone: string };
  policy: BookingPolicy;
  service: { durationMinutes: number };
  /** Providers able to do the service (active, linked through staff_services), in display order. */
  staffList: ReadonlyArray<{ id: string }>;
  hours: readonly WeeklyRange[];
  breaks: readonly WeeklyRange[];
  timeOff: readonly TimeOffRange[];
  occupied: readonly OccupiedInterval[];
  /** From the injected Clock. */
  now: Date;
  /** `staffId` = one provider; absent = every provider ("any"). */
  filters?: { staffId?: string };
}

/** Everything `computeSlots` needs except the date, plus the slot to check. */
export interface SlotCheckInput extends Omit<ComputeSlotsInput, 'date' | 'filters'> {
  slot: { staffId: string; startsAt: Date };
}
