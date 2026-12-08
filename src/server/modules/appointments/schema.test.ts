import { describe, expect, it } from 'vitest';
import { bookAppointmentSchema } from './schema';

const valid = {
  customerName: 'Ada',
  customerEmail: 'ada@example.test',
  serviceId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  staffId: 'any',
  startsAt: '2030-01-01T10:00:00+07:00',
  customerTimezone: 'Asia/Bangkok',
  idempotencyKey: 'abcdefgh-1234',
};
describe('bookAppointmentSchema', () => {
  it('accepts valid any-staff input and optional contact fields', () =>
    expect(bookAppointmentSchema.safeParse(valid).success).toBe(true));
  it.each([
    [{ ...valid, customerName: '  ' }],
    [{ ...valid, customerEmail: 'not-email' }],
    [{ ...valid, staffId: 'invalid' }],
    [{ ...valid, startsAt: 'tomorrow' }],
    [{ ...valid, customerTimezone: 'Mars/Olympus' }],
    [{ ...valid, idempotencyKey: 'x' }],
  ])('rejects malformed input', (input) =>
    expect(bookAppointmentSchema.safeParse(input).success).toBe(false),
  );
});
