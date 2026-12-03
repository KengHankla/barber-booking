import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';
import { BUDDHIST_YEAR_FORMAT, fromPickerValue, toPickerValue } from './local-date-value';

describe('LocalDate <-> picker value (ADR-0008)', () => {
  it.each(['2026-12-01', '2028-02-29', '2027-01-01'])('round-trips %s', (date) => {
    expect(fromPickerValue(toPickerValue(date))).toBe(date);
  });

  it('keeps the calendar day (local midnight, no zone shift)', () => {
    const value = toPickerValue('2026-12-31')!;
    expect([value.year(), value.month() + 1, value.date()]).toEqual([2026, 12, 31]);
  });

  it('empty and invalid values become null', () => {
    expect(toPickerValue(null)).toBeNull();
    expect(toPickerValue('')).toBeNull();
    expect(fromPickerValue(null)).toBeNull();
    expect(fromPickerValue(dayjs('not a date'))).toBeNull();
  });

  it('panel years use the Buddhist era', () => {
    expect(toPickerValue('2026-12-01')!.format(BUDDHIST_YEAR_FORMAT)).toBe('2569');
  });
});
