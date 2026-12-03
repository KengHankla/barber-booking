import { addLocalDays, localDateOf, localMinuteOf, wallToUtc, weekdayOf } from '@/lib/time';
import type {
  ComputeSlotsInput,
  OccupiedInterval,
  Slot,
  SlotCheckInput,
  StaffSlots,
  TimeOffRange,
  WeeklyRange,
} from './types';

/**
 * Slot engine (T2.8, ADR-0004, architecture.md 10/10.1). Pure: no I/O, no clock, no config;
 * the policy, the time and all data are parameters. The availability page (T2.9) and booking
 * (T3.3, via `isSlotBookable`) use this same code, so what is shown is what can be booked.
 *
 * Per provider, for the shop-local `date`:
 * 1. Nothing outside the booking window: date after shop-local today + maxAdvanceDays, or a
 *    start before now + minNoticeMinutes.
 * 2. Nothing on a day off (whole shop or this provider).
 * 3. Each shift of that weekday becomes a UTC range (wall-clock -> instant in the shop zone, so
 *    09:00 stays 09:00 across DST). A slot starts on the step grid counted from local 00:00 and
 *    the service (real elapsed minutes) must end inside the same shift.
 * 4. Slots overlapping a break or an occupying appointment are dropped. Ranges are half-open
 *    `[start, end)`, so touching is not overlapping (same as the DB exclusion constraints).
 *
 * Starts are found on the UTC 5-minute grid and kept when their local minute is a multiple of
 * the step. Every allowed step is a multiple of 5 and every zone offset in use is a multiple of
 * 15 minutes, so no aligned start is missed. On a 25-hour day the repeated local hour yields two
 * real slots per grid time; on a 23-hour day the skipped hour yields none.
 */

const MINUTE_MS = 60_000;
const TICK_MS = 5 * MINUTE_MS;

interface Range {
  start: number;
  end: number;
}

const coversDate = (off: TimeOffRange, date: string) =>
  off.startDate <= date && date <= off.endDate;

/** Confirmed appointments and unexpired holds occupy time (schema.md section 4). */
function occupies(appointment: OccupiedInterval, now: Date): boolean {
  if (appointment.status === 'confirmed') return true;
  if (appointment.status !== 'pending_payment') return false;
  // A hold without expiry should not exist (DB check); treat it as occupying (fail safe).
  return appointment.holdExpiresAt === null || appointment.holdExpiresAt > now;
}

export function computeSlots(input: ComputeSlotsInput): StaffSlots[] {
  const { date, policy, now } = input;
  const zone = input.tenant.timezone;
  const durationMinutes = input.service.durationMinutes;
  if (!Number.isInteger(durationMinutes) || durationMinutes <= 0) {
    throw new RangeError('service.durationMinutes must be a positive integer');
  }
  // Validates date and zone (RangeError) before any work.
  const weekday = weekdayOf(date, zone);

  const wanted = input.filters?.staffId;
  const staffList =
    wanted === undefined ? input.staffList : input.staffList.filter((s) => s.id === wanted);

  const lastBookableDate = addLocalDays(localDateOf(now, zone), policy.maxAdvanceDays);
  const shopClosed = input.timeOff.some((off) => off.staffId === null && coversDate(off, date));
  const open = date <= lastBookableDate && !shopClosed;

  const context: DayContext = {
    date,
    zone,
    weekday,
    durationMs: durationMinutes * MINUTE_MS,
    stepMinutes: policy.slotStepMinutes,
    earliestStart: now.getTime() + policy.minNoticeMinutes * MINUTE_MS,
    now,
  };
  return staffList.map((staff) => ({
    staffId: staff.id,
    slots: open ? slotsForStaff(staff.id, input, context) : [],
  }));
}

interface DayContext {
  date: string;
  zone: string;
  weekday: number;
  durationMs: number;
  stepMinutes: number;
  earliestStart: number;
  now: Date;
}

function slotsForStaff(staffId: string, input: ComputeSlotsInput, day: DayContext): Slot[] {
  if (input.timeOff.some((off) => off.staffId === staffId && coversDate(off, day.date))) return [];

  const ofThisDay = (r: WeeklyRange) => r.staffId === staffId && r.weekday === day.weekday;
  const toInstants = (r: WeeklyRange): Range => ({
    start: wallToUtc(day.date, r.startMinute, day.zone).getTime(),
    end: wallToUtc(day.date, r.endMinute, day.zone).getTime(),
  });

  const shifts = input.hours.filter(ofThisDay).map(toInstants);
  // Breaks are always subtracted, even if (bad data) one lies outside its shift.
  const blocked: Range[] = [
    ...input.breaks.filter(ofThisDay).map(toInstants),
    ...input.occupied
      .filter((a) => a.staffId === staffId && occupies(a, day.now))
      .map((a) => ({ start: a.startsAt.getTime(), end: a.endsAt.getTime() })),
  ];

  const starts = new Set<number>(); // overlapping shift rows (bad data) must not duplicate slots
  for (const shift of shifts) {
    const from = Math.max(shift.start, day.earliestStart);
    for (
      let t = Math.ceil(from / TICK_MS) * TICK_MS;
      t + day.durationMs <= shift.end;
      t += TICK_MS
    ) {
      if (localMinuteOf(new Date(t), day.zone) % day.stepMinutes !== 0) continue;
      const end = t + day.durationMs;
      if (blocked.some((b) => t < b.end && b.start < end)) continue;
      starts.add(t);
    }
  }

  return [...starts]
    .sort((a, b) => a - b)
    .map((t) => ({ staffId, startsAt: new Date(t), endsAt: new Date(t + day.durationMs) }));
}

/**
 * Whether `slot` is one the engine would offer right now. Booking (T3.3) calls this with data
 * loaded in its transaction; the exclusion constraint still decides races (ADR-0002).
 */
export function isSlotBookable(input: SlotCheckInput): boolean {
  const { slot, ...rest } = input;
  const date = localDateOf(slot.startsAt, rest.tenant.timezone);
  const [entry] = computeSlots({ ...rest, date, filters: { staffId: slot.staffId } });
  const start = slot.startsAt.getTime();
  return entry?.slots.some((s) => s.startsAt.getTime() === start) ?? false;
}
