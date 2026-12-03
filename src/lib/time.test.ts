import { describe, expect, it } from 'vitest';
import {
  addLocalDays,
  formatInZone,
  formatLocalDate,
  formatMinuteOfDay,
  isLocalDate,
  isValidZone,
  listTimeZones,
  localDateOf,
  localDayRangeUtc,
  localMinuteOf,
  parseMinuteOfDay,
  utcOffsetLabel,
  wallToUtc,
  weekdayOf,
} from './time';

const iso = (d: Date) => d.toISOString();
const HOUR = 3_600_000;

describe('isValidZone', () => {
  it.each(['Asia/Bangkok', 'Pacific/Auckland', 'America/New_York', 'Asia/Kolkata'])(
    'accepts %s',
    (zone) => {
      expect(isValidZone(zone)).toBe(true);
    },
  );

  it.each(['', 'Mars/Olympus', '+07:00', 'asia/bangkok', 'Bangkok'])('rejects %j', (zone) => {
    expect(isValidZone(zone)).toBe(false);
  });
});

describe('listTimeZones', () => {
  it('lists IANA zones from Intl, including Asia/Bangkok', () => {
    const zones = listTimeZones();
    expect(zones).toContain('Asia/Bangkok');
    expect(zones.length).toBeGreaterThan(300);
  });

  it('shows current IANA names instead of the legacy ids some ICU builds list', () => {
    const zones = listTimeZones();
    expect(zones).toContain('Asia/Kolkata');
    expect(zones).not.toContain('Asia/Calcutta');
    expect(zones).toContain('Asia/Ho_Chi_Minh');
    expect(zones.every(isValidZone)).toBe(true);
  });
});

describe('isLocalDate', () => {
  it.each(['2026-01-01', '2028-02-29', '2026-12-31'])('accepts %s', (d) => {
    expect(isLocalDate(d)).toBe(true);
  });
  it.each(['2026-02-29', '2026-13-01', '2026-1-1', '26-01-01', '2026-01-01T00:00', '', '2569-1'])(
    'rejects %j',
    (d) => {
      expect(isLocalDate(d)).toBe(false);
    },
  );
});

describe('wallToUtc (ADR-0004: gap -> shift forward, overlap -> first occurrence)', () => {
  it.each([
    // zone, local date, minute of day, expected UTC
    ['Asia/Bangkok', '2026-12-01', 9 * 60, '2026-12-01T02:00:00.000Z'],
    ['Asia/Bangkok', '2026-12-01', 0, '2026-11-30T17:00:00.000Z'],
    ['Asia/Bangkok', '2026-12-01', 1440, '2026-12-01T17:00:00.000Z'],
    ['Asia/Kolkata', '2026-12-01', 9 * 60, '2026-12-01T03:30:00.000Z'],
    ['Asia/Kolkata', '2026-12-01', 0, '2026-11-30T18:30:00.000Z'],
    // New York: EST (-5) in winter, EDT (-4) in summer
    ['America/New_York', '2026-01-15', 9 * 60, '2026-01-15T14:00:00.000Z'],
    ['America/New_York', '2026-07-15', 9 * 60, '2026-07-15T13:00:00.000Z'],
    // Auckland: NZDT (+13) in December, NZST (+12) in July
    ['Pacific/Auckland', '2026-12-01', 9 * 60, '2026-11-30T20:00:00.000Z'],
    ['Pacific/Auckland', '2026-07-01', 9 * 60, '2026-06-30T21:00:00.000Z'],
  ])('%s %s minute %i -> %s', (zone, date, minute, expected) => {
    expect(iso(wallToUtc(date, minute, zone))).toBe(expected);
  });

  it.each([
    // New York spring forward 2026-03-08 02:00 -> 03:00: 02:30 does not exist -> 03:30 EDT
    ['America/New_York', '2026-03-08', 150, '2026-03-08T07:30:00.000Z'],
    // Auckland spring forward 2026-09-27 02:00 -> 03:00: 02:30 -> 03:30 NZDT
    ['Pacific/Auckland', '2026-09-27', 150, '2026-09-26T14:30:00.000Z'],
  ])('non-existent local time shifts forward: %s %s minute %i', (zone, date, minute, expected) => {
    expect(iso(wallToUtc(date, minute, zone))).toBe(expected);
  });

  it.each([
    // New York fall back 2026-11-01 02:00 -> 01:00: 01:30 happens twice, first is EDT (-4)
    ['America/New_York', '2026-11-01', 90, '2026-11-01T05:30:00.000Z'],
    // Auckland fall back 2026-04-05 03:00 -> 02:00: 02:30 happens twice, first is NZDT (+13)
    ['Pacific/Auckland', '2026-04-05', 150, '2026-04-04T13:30:00.000Z'],
  ])('ambiguous local time uses the first occurrence: %s %s', (zone, date, minute, expected) => {
    expect(iso(wallToUtc(date, minute, zone))).toBe(expected);
  });

  it('rejects an invalid zone, date or minute', () => {
    expect(() => wallToUtc('2026-12-01', 60, 'Mars/Olympus')).toThrow(RangeError);
    expect(() => wallToUtc('2026-02-30', 60, 'Asia/Bangkok')).toThrow(RangeError);
    expect(() => wallToUtc('2026-12-01', -1, 'Asia/Bangkok')).toThrow(RangeError);
    expect(() => wallToUtc('2026-12-01', 1441, 'Asia/Bangkok')).toThrow(RangeError);
    expect(() => wallToUtc('2026-12-01', 1.5, 'Asia/Bangkok')).toThrow(RangeError);
  });
});

describe('localDayRangeUtc', () => {
  it.each([
    ['Asia/Bangkok', '2026-12-01', '2026-11-30T17:00:00.000Z', 24],
    ['Asia/Kolkata', '2026-12-01', '2026-11-30T18:30:00.000Z', 24],
    ['America/New_York', '2026-03-08', '2026-03-08T05:00:00.000Z', 23],
    ['America/New_York', '2026-11-01', '2026-11-01T04:00:00.000Z', 25],
    ['Pacific/Auckland', '2026-09-27', '2026-09-26T12:00:00.000Z', 23],
    ['Pacific/Auckland', '2026-04-05', '2026-04-04T11:00:00.000Z', 25],
  ])('%s %s starts at %s and lasts %i hours', (zone, date, start, hours) => {
    const range = localDayRangeUtc(date, zone);
    expect(iso(range.start)).toBe(start);
    expect((range.end.getTime() - range.start.getTime()) / HOUR).toBe(hours);
    // The next local day starts where this one ends.
    expect(range.end).toEqual(localDayRangeUtc(addLocalDays(date, 1), zone).start);
  });
});

describe('localDateOf and weekdayOf: the local date can differ from the UTC date', () => {
  it.each([
    // instant, zone, local date, ISO weekday
    ['2026-12-31T17:30:00Z', 'Asia/Bangkok', '2027-01-01', 5],
    ['2026-12-31T17:30:00Z', 'UTC', '2026-12-31', 4],
    ['2026-12-01T11:30:00Z', 'Pacific/Auckland', '2026-12-02', 3],
    ['2026-12-01T03:00:00Z', 'America/New_York', '2026-11-30', 1],
    ['2026-11-30T18:29:00Z', 'Asia/Kolkata', '2026-11-30', 1],
    ['2026-11-30T18:30:00Z', 'Asia/Kolkata', '2026-12-01', 2],
  ])('%s in %s is %s (weekday %i)', (instant, zone, date, weekday) => {
    expect(localDateOf(new Date(instant), zone)).toBe(date);
    expect(weekdayOf(new Date(instant), zone)).toBe(weekday);
  });

  it('weekdayOf a local date string is its ISO weekday (1 = Monday ... 7 = Sunday)', () => {
    expect(weekdayOf('2026-11-30', 'Asia/Bangkok')).toBe(1);
    expect(weekdayOf('2026-12-06', 'Pacific/Auckland')).toBe(7);
  });

  it('rejects an invalid local date', () => {
    expect(() => weekdayOf('2026-02-30', 'Asia/Bangkok')).toThrow(RangeError);
  });
});

describe('localMinuteOf: minutes from local 00:00 of an instant', () => {
  it.each([
    ['2026-12-01T02:00:00Z', 'Asia/Bangkok', 540],
    ['2026-11-30T17:00:00Z', 'Asia/Bangkok', 0],
    ['2026-11-30T16:59:00Z', 'Asia/Bangkok', 1439],
    ['2026-12-01T03:30:00Z', 'Asia/Kolkata', 540],
    // New York fall back 2026-11-01: 01:30 happens at 05:30Z (EDT) and again at 06:30Z (EST)
    ['2026-11-01T05:30:00Z', 'America/New_York', 90],
    ['2026-11-01T06:30:00Z', 'America/New_York', 90],
    // New York spring forward 2026-03-08: 07:00Z is 03:00 EDT (02:xx never happens)
    ['2026-03-08T07:00:00Z', 'America/New_York', 180],
    ['2026-03-08T06:59:00Z', 'America/New_York', 119],
  ])('%s in %s -> minute %i', (instant, zone, minute) => {
    expect(localMinuteOf(new Date(instant), zone)).toBe(minute);
  });

  it('round-trips wallToUtc for existing local times', () => {
    expect(
      localMinuteOf(wallToUtc('2026-07-01', 615, 'Pacific/Auckland'), 'Pacific/Auckland'),
    ).toBe(615);
  });

  it('rejects an invalid zone', () => {
    expect(() => localMinuteOf(new Date(), 'Mars/Olympus')).toThrow(RangeError);
  });
});

describe('addLocalDays', () => {
  it('moves across month, year and DST boundaries by calendar days', () => {
    expect(addLocalDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addLocalDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addLocalDays('2026-03-07', 2)).toBe('2026-03-09');
    expect(addLocalDays('2026-12-01', 0)).toBe('2026-12-01');
  });
});

describe('formatInZone (th-TH, Buddhist year, display only)', () => {
  const newYearInBangkok = new Date('2026-12-31T17:30:00Z');

  it('shows the shop-local date with the Buddhist year (ADR-0004 required case)', () => {
    expect(formatInZone(newYearInBangkok, 'Asia/Bangkok', 'date')).toBe('1 ม.ค. 2570');
  });

  it('shows the same instant in another zone on its own local date', () => {
    expect(formatInZone(newYearInBangkok, 'America/New_York', 'date')).toBe('31 ธ.ค. 2569');
  });

  it('formats time as 24-hour HH:mm', () => {
    expect(formatInZone(newYearInBangkok, 'Asia/Bangkok', 'time')).toBe('00:30');
    expect(formatInZone(newYearInBangkok, 'Asia/Kolkata', 'time')).toBe('23:00');
  });

  it('formats date and time together', () => {
    expect(formatInZone(newYearInBangkok, 'Asia/Kolkata', 'dateTime')).toBe('31 ธ.ค. 2569 23:00');
  });

  it('formats a long date with weekday', () => {
    expect(formatInZone(newYearInBangkok, 'Asia/Bangkok', 'dateLong')).toBe(
      'วันศุกร์ที่ 1 มกราคม พ.ศ. 2570',
    );
  });

  it('defaults to dateTime', () => {
    expect(formatInZone(newYearInBangkok, 'Asia/Bangkok')).toBe('1 ม.ค. 2570 00:30');
  });

  it('does not change values returned for API/URL: those stay ISO Gregorian', () => {
    expect(localDateOf(newYearInBangkok, 'Asia/Bangkok')).toBe('2027-01-01');
    expect(newYearInBangkok.toISOString()).toBe('2026-12-31T17:30:00.000Z');
  });

  it('rejects an invalid zone', () => {
    expect(() => formatInZone(newYearInBangkok, 'Mars/Olympus')).toThrow(RangeError);
  });
});

describe('utcOffsetLabel', () => {
  it.each([
    ['2026-12-01T00:00:00Z', 'Asia/Bangkok', 'UTC+7'],
    ['2026-12-01T00:00:00Z', 'Asia/Kolkata', 'UTC+5:30'],
    ['2026-12-01T00:00:00Z', 'Pacific/Auckland', 'UTC+13'],
    ['2026-07-01T00:00:00Z', 'Pacific/Auckland', 'UTC+12'],
    ['2026-07-01T00:00:00Z', 'America/New_York', 'UTC-4'],
    ['2026-07-01T00:00:00Z', 'UTC', 'UTC+0'],
  ])('%s in %s -> %s', (instant, zone, label) => {
    expect(utcOffsetLabel(new Date(instant), zone)).toBe(label);
  });
});

describe('formatMinuteOfDay', () => {
  it.each([
    [0, '00:00'],
    [9 * 60 + 5, '09:05'],
    [23 * 60 + 59, '23:59'],
    [1440, '24:00'],
  ])('%i -> %s', (minute, text) => {
    expect(formatMinuteOfDay(minute)).toBe(text);
  });

  it.each([-1, 1441, 1.5, Number.NaN])('rejects %d', (minute) => {
    expect(() => formatMinuteOfDay(minute)).toThrow(RangeError);
  });
});

describe('parseMinuteOfDay', () => {
  it.each([
    ['00:00', 0],
    ['09:30', 570],
    ['23:59', 1439],
    ['24:00', 1440],
    [' 08:15 ', 495],
  ])('%j -> %i', (text, minute) => {
    expect(parseMinuteOfDay(text)).toBe(minute);
  });

  it.each(['', '9:30', '24:01', '25:00', '12:60', '12:5', 'ab:cd', '12-30'])(
    'rejects %j',
    (text) => {
      expect(parseMinuteOfDay(text)).toBeUndefined();
    },
  );
});

describe('formatLocalDate', () => {
  it('formats a shop-local calendar date with the Buddhist year, independent of any zone', () => {
    expect(formatLocalDate('2026-12-31')).toBe('31 ธ.ค. 2569');
    expect(formatLocalDate('2027-01-01', 'dateLong')).toBe('วันศุกร์ที่ 1 มกราคม พ.ศ. 2570');
  });

  it('rejects an invalid date', () => {
    expect(() => formatLocalDate('2026-02-29')).toThrow(RangeError);
  });
});
