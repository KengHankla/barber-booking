import dayjs, { type Dayjs } from 'dayjs';
import buddhistEra from 'dayjs/plugin/buddhistEra';
import 'dayjs/locale/th';
import type { LocalDate } from '@/lib/time';

/**
 * The only bridge between antd's Dayjs values and the app's LocalDate strings (ADR-0008,
 * ADR-0004). Dayjs is used to talk to the picker, never to format text for people: display
 * text goes through formatLocalDate (lib/time, Thai + Buddhist year).
 */
dayjs.extend(buddhistEra);

/** Panel header / year cells in Buddhist years ("BBBB" comes from the buddhistEra plugin). */
export const BUDDHIST_YEAR_FORMAT = 'BBBB';

/** `YYYY-MM-DD` -> Dayjs at local midnight (the picker's calendar day), or null. */
export function toPickerValue(date: LocalDate | null | undefined): Dayjs | null {
  // dayjs parses an ISO date-only string as local midnight (unlike `new Date('2026-12-01')`).
  return date ? dayjs(date) : null;
}

/** Picker value -> `YYYY-MM-DD` (Gregorian, machine format for actions and URLs), or null. */
export function fromPickerValue(value: Dayjs | null | undefined): LocalDate | null {
  return value && value.isValid() ? value.format('YYYY-MM-DD') : null;
}
