import { describe, expect, it } from 'vitest';
import { th } from '@/i18n/th';
import {
  copyScheduleSchema,
  createTimeOffSchema,
  saveScheduleSchema,
  TIME_OFF_MAX_DAYS,
} from './schema';

const ID = '00000000-0000-4000-8000-000000000001';
const ID2 = '00000000-0000-4000-8000-000000000002';
const ts = th.schedule.errors;
const tt = th.timeOff.errors;

const messages = (result: {
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}): Record<string, string> =>
  Object.fromEntries(
    (result.error?.issues ?? []).map((i) => [i.path.map(String).join('.'), i.message]),
  );

describe('saveScheduleSchema', () => {
  it('accepts HH:MM text or minutes and outputs minutes (idempotent)', () => {
    const once = saveScheduleSchema.parse({
      staffId: ID,
      days: [
        {
          weekday: 1,
          shifts: [{ startMinute: '09:00', endMinute: '24:00' }],
          breaks: [{ startMinute: 720, endMinute: '13:00' }],
        },
      ],
    });
    expect(once.days[0]).toEqual({
      weekday: 1,
      shifts: [{ startMinute: 540, endMinute: 1440 }],
      breaks: [{ startMinute: 720, endMinute: 780 }],
    });
    expect(saveScheduleSchema.parse(once)).toEqual(once);
  });

  it('maps rule violations to Thai messages on the row path', () => {
    const result = saveScheduleSchema.safeParse({
      staffId: ID,
      days: [
        {
          weekday: 1,
          shifts: [{ startMinute: 540, endMinute: 1080 }],
          breaks: [{ startMinute: 1140, endMinute: 1200 }],
        },
        { weekday: 2, shifts: [{ startMinute: 600, endMinute: 600 }], breaks: [] },
      ],
    });
    expect(messages(result)).toEqual({
      'days.0.breaks.0': ts.breakOutsideShift,
      'days.1.shifts.0': ts.startBeforeEnd,
    });
  });

  it('rejects malformed times and weekdays outside 1-7', () => {
    const result = saveScheduleSchema.safeParse({
      staffId: ID,
      days: [{ weekday: 8, shifts: [{ startMinute: '9:00', endMinute: '18:00' }], breaks: [] }],
    });
    expect(messages(result)).toMatchObject({ 'days.0.shifts.0.startMinute': ts.timeFormat });
    expect(Object.keys(messages(result))).toContain('days.0.weekday');
  });
});

describe('copyScheduleSchema', () => {
  it('needs at least one target other than the source', () => {
    expect(messages(copyScheduleSchema.safeParse({ fromStaffId: ID, toStaffIds: [] }))).toEqual({
      toStaffIds: th.schedule.copyNoTarget,
    });
    expect(
      messages(copyScheduleSchema.safeParse({ fromStaffId: ID, toStaffIds: [ID2, ID] })),
    ).toEqual({ toStaffIds: ts.sameStaff });
  });
});

describe('createTimeOffSchema (US-08)', () => {
  const base = { staffId: null, startDate: '2026-12-31', endDate: '2027-01-02', reason: ' ปีใหม่ ' };

  it('accepts a whole-shop range and trims the note', () => {
    expect(createTimeOffSchema.parse(base)).toEqual({ ...base, reason: 'ปีใหม่' });
  });

  it('accepts a single day and a provider', () => {
    expect(
      createTimeOffSchema.parse({ ...base, staffId: ID, endDate: '2026-12-31', reason: '' }),
    ).toMatchObject({ staffId: ID, endDate: '2026-12-31', reason: '' });
  });

  it('rejects an end before the start', () => {
    expect(messages(createTimeOffSchema.safeParse({ ...base, endDate: '2026-12-30' }))).toEqual({
      endDate: tt.endBeforeStart,
    });
  });

  it.each(['2026-02-29', '31/12/2026', '', '2026-13-01'])('rejects date %j', (startDate) => {
    expect(messages(createTimeOffSchema.safeParse({ ...base, startDate }))).toEqual({
      startDate: tt.dateInvalid,
    });
  });

  it(`allows at most ${TIME_OFF_MAX_DAYS} days`, () => {
    expect(
      createTimeOffSchema.safeParse({ ...base, startDate: '2026-01-01', endDate: '2026-12-31' })
        .success,
    ).toBe(true); // 365 days
    expect(
      messages(
        createTimeOffSchema.safeParse({ ...base, startDate: '2026-01-01', endDate: '2027-01-02' }),
      ),
    ).toEqual({ endDate: tt.tooLong(TIME_OFF_MAX_DAYS) });
  });
});
