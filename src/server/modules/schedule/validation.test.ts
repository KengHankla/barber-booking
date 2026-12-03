import { describe, expect, it } from 'vitest';
import { SEEDED_WEEKLY_SCHEDULES } from '@/server/db/seed/schedule';
import { validateWeeklySchedule, type DaySchedule } from './validation';

const r = (startMinute: number, endMinute: number) => ({ startMinute, endMinute });
const H = (h: number, m = 0) => h * 60 + m;
const day = (shifts: DaySchedule['shifts'], breaks: DaySchedule['breaks'] = [], weekday = 1) => ({
  weekday,
  shifts,
  breaks,
});
const codes = (days: DaySchedule[]) =>
  validateWeeklySchedule(days).map((i) => `${i.path.join('.')}:${i.code}`);

describe('validateWeeklySchedule (US-07)', () => {
  it('accepts every seeded provider schedule in both demo shops', () => {
    for (const shop of ['Suai Jai', 'Kiwi Cuts']) {
      for (const [providerIndex, schedule] of SEEDED_WEEKLY_SCHEDULES.entries()) {
        expect(validateWeeklySchedule(schedule), `${shop}, provider ${providerIndex + 1}`).toEqual(
          [],
        );
      }
    }
  });

  it('accepts 09:00-18:00 with lunch 12:00-13:00', () => {
    expect(codes([day([r(H(9), H(18))], [r(H(12), H(13))])])).toEqual([]);
  });

  it('accepts an empty week and a closed day (no shifts, no breaks)', () => {
    expect(codes([])).toEqual([]);
    expect(codes([day([])])).toEqual([]);
  });

  describe('start < end', () => {
    it.each([
      [H(10), H(10)],
      [H(18), H(9)],
    ])('rejects a shift %i-%i', (start, end) => {
      expect(codes([day([r(start, end)])])).toEqual(['0.shifts.0:startBeforeEnd']);
    });

    it('rejects a break that ends before it starts', () => {
      expect(codes([day([r(H(9), H(18))], [r(H(13), H(12))])])).toEqual([
        '0.breaks.0:startBeforeEnd',
      ]);
    });
  });

  describe('24:00 boundary', () => {
    it('accepts a shift ending at 24:00 and a break ending at 24:00 inside it', () => {
      expect(codes([day([r(H(18), 1440)], [r(H(23), 1440)])])).toEqual([]);
    });

    it('accepts a whole-day shift 00:00-24:00', () => {
      expect(codes([day([r(0, 1440)])])).toEqual([]);
    });

    it('rejects a shift starting at 24:00 (nothing after midnight belongs to this day)', () => {
      expect(codes([day([r(1440, 1440)])])).toEqual(['0.shifts.0:startBeforeEnd']);
    });

    it.each([
      [H(22), 1441],
      [-1, H(2)],
      [H(9) + 0.5, H(10)],
    ])('rejects minutes outside 0-1440 or fractional (%d-%d)', (start, end) => {
      expect(codes([day([r(start, end)])])).toEqual(['0.shifts.0:outOfDay']);
    });
  });

  describe('overlaps within one day', () => {
    it('accepts a split shift whose parts touch (09:00-12:00, 12:00-15:00)', () => {
      expect(codes([day([r(H(9), H(12)), r(H(12), H(15))])])).toEqual([]);
    });

    it('accepts separate shifts given out of order', () => {
      expect(codes([day([r(H(17), H(20)), r(H(9), H(12))])])).toEqual([]);
    });

    it('rejects overlapping shifts and marks the later one', () => {
      expect(codes([day([r(H(9), H(13)), r(H(12), H(15))])])).toEqual(['0.shifts.1:shiftOverlap']);
    });

    it('rejects a shift contained in another', () => {
      expect(codes([day([r(H(9), H(18)), r(H(10), H(11))])])).toEqual(['0.shifts.1:shiftOverlap']);
    });

    it('rejects overlapping breaks, touching breaks are fine', () => {
      expect(codes([day([r(H(9), H(18))], [r(H(12), H(13)), r(H(12, 30), H(14))])])).toEqual([
        '0.breaks.1:breakOverlap',
      ]);
      expect(codes([day([r(H(9), H(18))], [r(H(12), H(13)), r(H(13), H(14))])])).toEqual([]);
    });

    it('same times on different days do not overlap', () => {
      expect(codes([day([r(H(9), H(18))], [], 1), day([r(H(9), H(18))], [], 2)])).toEqual([]);
    });
  });

  describe('break inside a shift', () => {
    it('rejects a break entirely outside the shift', () => {
      expect(codes([day([r(H(9), H(18))], [r(H(19), H(20))])])).toEqual([
        '0.breaks.0:breakOutsideShift',
      ]);
    });

    it('rejects a break sticking out of the shift on either side', () => {
      expect(codes([day([r(H(9), H(18))], [r(H(8, 30), H(9, 30))])])).toEqual([
        '0.breaks.0:breakOutsideShift',
      ]);
      expect(codes([day([r(H(9), H(18))], [r(H(17, 30), H(18, 30))])])).toEqual([
        '0.breaks.0:breakOutsideShift',
      ]);
    });

    it('accepts a break exactly as long as the shift edges allow', () => {
      expect(codes([day([r(H(9), H(18))], [r(H(9), H(10)), r(H(17), H(18))])])).toEqual([]);
    });

    it('rejects a break in the gap between two split shifts', () => {
      expect(codes([day([r(H(9), H(12)), r(H(13), H(18))], [r(H(12), H(13))])])).toEqual([
        '0.breaks.0:breakOutsideShift',
      ]);
    });

    it('accepts a break across two touching shifts (continuous working time)', () => {
      expect(codes([day([r(H(9), H(12)), r(H(12), H(18))], [r(H(11, 30), H(12, 30))])])).toEqual(
        [],
      );
    });

    it('rejects a break on a closed day', () => {
      expect(codes([day([], [r(H(12), H(13))])])).toEqual(['0.breaks.0:breakOutsideShift']);
    });

    it('does not compare breaks with an invalid shift twice', () => {
      expect(codes([day([r(H(18), H(9))], [r(H(12), H(13))])])).toEqual([
        '0.shifts.0:startBeforeEnd',
        '0.breaks.0:breakOutsideShift',
      ]);
    });
  });

  it('rejects the same weekday twice', () => {
    expect(codes([day([r(H(9), H(12))], [], 3), day([r(H(13), H(15))], [], 3)])).toEqual([
      '1.weekday:duplicateDay',
    ]);
  });
});
