'use client';

import { DatePicker, type DatePickerProps } from 'antd';
import thTH from 'antd/locale/th_TH';
import { formatLocalDate, type LocalDate } from '@/lib/time';
import { BUDDHIST_YEAR_FORMAT, fromPickerValue, toPickerValue } from './local-date-value';

const baseLocale = thTH.DatePicker!;
/** Thai antd picker texts with Buddhist years in the panel header and year cells. */
const locale: NonNullable<DatePickerProps['locale']> = {
  ...baseLocale,
  lang: {
    ...baseLocale.lang,
    yearFormat: BUDDHIST_YEAR_FORMAT,
    cellYearFormat: BUDDHIST_YEAR_FORMAT,
  },
};

export type LocalDatePickerProps = Omit<
  DatePickerProps,
  'value' | 'defaultValue' | 'onChange' | 'format' | 'locale' | 'picker' | 'multiple'
> & {
  value?: LocalDate | null;
  onChange?: (value: LocalDate | null) => void;
};

/**
 * The dashboard's date input (ADR-0008): value is a shop-local `YYYY-MM-DD` string, the field
 * shows it through formatLocalDate ("1 ธ.ค. 2569"). Works as a Form.Item child (value/onChange).
 * Never use antd DatePicker directly: its `format` would print Gregorian years via dayjs.
 * Typing a date is not supported (display format is a function); pick from the panel.
 */
export function LocalDatePicker({ value, onChange, ...rest }: LocalDatePickerProps) {
  return (
    <DatePicker
      {...rest}
      locale={locale}
      value={toPickerValue(value)}
      format={(day) => formatLocalDate(fromPickerValue(day)!)}
      inputReadOnly
      onChange={(day) => onChange?.(fromPickerValue(Array.isArray(day) ? day[0] : day))}
    />
  );
}
