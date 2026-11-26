import { describe, expect, it } from 'vitest';
import { bookingPolicyFromEnv, getBookingPolicy, type BookingPolicy } from './booking-policy';

describe('booking policy (architecture.md 10.1)', () => {
  it('maps BOOKING_* env values to BookingPolicy', () => {
    const policy: BookingPolicy = bookingPolicyFromEnv({
      BOOKING_HOLD_MINUTES: 15,
      BOOKING_REMINDER_HOURS_BEFORE: 2,
      BOOKING_CANCEL_DEADLINE_HOURS: 0,
      BOOKING_MIN_NOTICE_MINUTES: 30,
      BOOKING_MAX_ADVANCE_DAYS: 7,
      BOOKING_SLOT_STEP_MINUTES: 15,
    });
    expect(policy).toEqual({
      holdMinutes: 15,
      reminderHoursBefore: 2,
      cancelDeadlineHours: 0,
      minNoticeMinutes: 30,
      maxAdvanceDays: 7,
      slotStepMinutes: 15,
    });
  });

  it('getBookingPolicy(tenantId) is async and returns the defaults without BOOKING_* env', async () => {
    const policy = await getBookingPolicy('00000000-0000-4000-8000-000000000000', {});
    expect(policy).toEqual({
      holdMinutes: 10,
      reminderHoursBefore: 24,
      cancelDeadlineHours: 24,
      minNoticeMinutes: 120,
      maxAdvanceDays: 60,
      slotStepMinutes: 30,
    });
  });

  it('reads the given environment', async () => {
    const policy = await getBookingPolicy('t', { BOOKING_SLOT_STEP_MINUTES: '60' });
    expect(policy.slotStepMinutes).toBe(60);
  });

  it('rejects an out-of-range environment with the variable name', async () => {
    await expect(getBookingPolicy('t', { BOOKING_HOLD_MINUTES: '0' })).rejects.toThrow(
      /BOOKING_HOLD_MINUTES/,
    );
  });

  it('returns a frozen object so callers cannot change the shared policy', async () => {
    const policy = await getBookingPolicy('t', {});
    expect(Object.isFrozen(policy)).toBe(true);
  });

  it('without a source reads process.env once and reuses the parsed policy', async () => {
    const first = await getBookingPolicy('tenant-a');
    const second = await getBookingPolicy('tenant-b');
    expect(second).toBe(first);
    expect(first.slotStepMinutes).toBeGreaterThan(0);
  });
});
