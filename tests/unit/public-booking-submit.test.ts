import { describe, expect, it } from 'vitest';
import {
  bookingPayload,
  submissionError,
  nearestSlots,
} from '@/app/[slug]/_components/booking-submit';

describe('public booking submission', () => {
  const slot = { serviceId: 'service', staffId: 'any', startsAt: '2026-12-09T08:00:00Z' };
  const fields = {
    customerName: ' Demo ',
    customerEmail: ' demo@example.test ',
    customerPhone: ' ',
  };

  it('omits a blank phone and retains the same key on retry', () => {
    const payload = bookingPayload(fields, slot, 'retry-key', 'Asia/Bangkok');
    expect(payload).toEqual({
      ...slot,
      customerName: 'Demo',
      customerEmail: 'demo@example.test',
      idempotencyKey: 'retry-key',
      customerTimezone: 'Asia/Bangkok',
    });
    expect(bookingPayload(fields, slot, 'retry-key', 'Asia/Bangkok')).toEqual(payload);
  });

  it('converts Thai numbers only for THB shops in Thailand', () => {
    const local = { ...fields, customerPhone: '0812345678' };
    expect(bookingPayload(local, slot, 'key', 'UTC', true).customerPhone).toBe('+66812345678');
    expect(bookingPayload(local, slot, 'key', 'UTC').customerPhone).toBe('0812345678');
  });

  it('reads fields and distinguishes slot, time, rate and retry responses', () => {
    expect(
      submissionError(400, { fields: { customerEmail: 'email', startsAt: 'time' } }, null),
    ).toMatchObject({ fields: { customerEmail: 'email' }, message: 'time' });
    expect(submissionError(409, { code: 'SLOT_TAKEN' }, null).reselect).toBe('taken');
    expect(submissionError(422, { fields: { startsAt: 'time' } }, null)).toMatchObject({
      message: 'time',
      reselect: 'time',
    });
    expect(submissionError(429, {}, '23').wait).toBe(23);
    expect(submissionError(500, {}, null).message).toBeTruthy();
  });

  it('ranks alternatives by distance and excludes the rejected time', () => {
    const slots = [14, 9, 12, 10, 11].map((hour) => ({
      startsAt: `2026-12-09T${String(hour).padStart(2, '0')}:00:00Z`,
    }));
    expect(nearestSlots(slots, slots[4]!.startsAt)).toEqual([slots[3], slots[2], slots[1]]);
    expect(nearestSlots([], slots[4]!.startsAt)).toEqual([]);
  });
});
