/** Lightweight date formatting and validation for client bundles. Keep this file Luxon-free. */
export type LocalDate = string;
export type DisplayFormat = 'date' | 'dateLong' | 'time' | 'dateTime';

const LOCALE = 'th-TH-u-ca-buddhist';
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const OPTIONS: Record<DisplayFormat, Intl.DateTimeFormatOptions> = {
  date: { dateStyle: 'medium' },
  dateLong: { dateStyle: 'full' },
  time: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
  dateTime: { dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' },
};

export function isLocalDate(value: string): value is LocalDate {
  const match = DATE.exec(value);
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().slice(0, 10) === value;
}

function localNoon(date: LocalDate): Date {
  if (!isLocalDate(date)) throw new RangeError(`Invalid local date "${date}"`);
  return new Date(`${date}T12:00:00.000Z`);
}

export function formatInZone(instant: Date, zone: string, format: DisplayFormat = 'dateTime') {
  return new Intl.DateTimeFormat(LOCALE, { ...OPTIONS[format], timeZone: zone }).format(instant);
}

export function formatLocalDate(date: LocalDate, format: 'date' | 'dateLong' = 'date') {
  return formatInZone(localNoon(date), 'UTC', format);
}

export function formatLocalWeekday(
  date: LocalDate,
  zoneOrFormat?: string,
  requestedFormat: 'short' | 'long' = 'short',
) {
  const format =
    zoneOrFormat === 'short' || zoneOrFormat === 'long' ? zoneOrFormat : requestedFormat;
  return new Intl.DateTimeFormat(LOCALE, { weekday: format, timeZone: 'UTC' }).format(
    localNoon(date),
  );
}

export function systemTimeZone() {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function localDateOf(instant: Date, zone: string): LocalDate {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}
