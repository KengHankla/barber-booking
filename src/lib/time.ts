import { IANAZone } from 'luxon';

/**
 * The single time module (ADR-0004, architecture.md section 10). Nothing else imports Luxon or
 * calls Intl.DateTimeFormat / toLocale*String (ESLint enforces it), so the library can be
 * swapped (e.g. for Temporal) here only.
 *
 * Vocabulary:
 * - instant: a JS `Date` (UTC). Stored as timestamptz, sent over the API as ISO-8601 UTC.
 * - local date: `YYYY-MM-DD` (Gregorian) in the shop's zone. Used in DB `date` columns and URLs.
 * - minute of day: minutes from local 00:00, 0-1440 (1440 = 24:00 = next day's 00:00).
 *
 * Buddhist years (พ.ศ.) exist only in `formatInZone` output, never in values the API returns.
 *
 * Note: ICU (Node 24) lists some zones under legacy ids (Asia/Calcutta, Asia/Saigon,
 * Europe/Kiev). Both the legacy and the current IANA name are accepted; the UI shows the current.
 */

const CURRENT_NAME: Readonly<Record<string, string>> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Europe/Kiev': 'Europe/Kyiv',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'America/Godthab': 'America/Nuuk',
  'Pacific/Enderbury': 'Pacific/Kanton',
};

/** Region/City form with the usual IANA capitalisation (rejects "asia/bangkok", "+07:00"). */
const IANA_NAME = /^(?:UTC|[A-Z][A-Za-z_-]*(?:\/[A-Z0-9][A-Za-z0-9_+-]*)+)$/;

let supported: ReadonlySet<string> | undefined;

function supportedSet(): ReadonlySet<string> {
  supported ??= new Set(Intl.supportedValuesOf('timeZone'));
  return supported;
}

/** IANA zone names for pickers, current names, sorted. */
export function listTimeZones(): string[] {
  return [...supportedSet()].map((zone) => CURRENT_NAME[zone] ?? zone).sort();
}

/**
 * True for an IANA zone name the runtime knows: listed by `Intl.supportedValuesOf('timeZone')`
 * or an alias that resolves to a listed zone. Offsets and wrong capitalisation are rejected.
 */
export function isValidZone(zone: string): boolean {
  if (!IANA_NAME.test(zone)) return false;
  if (supportedSet().has(zone)) return true;
  try {
    const resolved = new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions()
      .timeZone;
    return supportedSet().has(resolved) || resolved === 'UTC';
  } catch {
    return false;
  }
}

/** Shop-local calendar date, ISO-8601 Gregorian (`2026-12-01`). */
export type LocalDate = string;

/** ISO weekday: 1 = Monday ... 7 = Sunday (same numbering as working_hours.weekday). */
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const MINUTES_PER_DAY = 1440;

const LOCAL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/** True for a real calendar date written `YYYY-MM-DD` (rejects 2026-02-29, 2026-1-1). */
export function isLocalDate(value: string): value is LocalDate {
  return parseLocalDate(value) !== undefined;
}

/** Midnight UTC of the date, in ms; undefined when not a real `YYYY-MM-DD` date. */
function parseLocalDate(value: string): number | undefined {
  const match = LOCAL_DATE.exec(value);
  if (!match) return undefined;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const ms = Date.UTC(y, m - 1, d);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) {
    return undefined;
  }
  return ms;
}

function requireLocalDate(value: string): number {
  const ms = parseLocalDate(value);
  if (ms === undefined) throw new RangeError(`Invalid local date "${value}" (expected YYYY-MM-DD)`);
  return ms;
}

function requireZone(zone: string): IANAZone {
  if (!isValidZone(zone)) throw new RangeError(`Invalid IANA time zone "${zone}"`);
  return IANAZone.create(zone);
}

function toLocalDateString(ms: number): LocalDate {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Instant of a wall-clock time in `zone`: local date + minutes from local 00:00 (0-1440).
 * DST rules (ADR-0004): a local time that does not exist (spring forward) moves forward by the
 * gap (02:30 -> 03:30); a local time that happens twice (fall back) uses the first occurrence.
 */
export function wallToUtc(date: LocalDate, minuteOfDay: number, zone: string): Date {
  const tz = requireZone(zone);
  const dayMs = requireLocalDate(date);
  if (!Number.isInteger(minuteOfDay) || minuteOfDay < 0 || minuteOfDay > MINUTES_PER_DAY) {
    throw new RangeError(`minuteOfDay must be an integer 0-${MINUTES_PER_DAY}`);
  }
  // The wall time read as if it were UTC. The real instant is wall - offset(instant).
  const wall = dayMs + minuteOfDay * MINUTE_MS;
  // Offsets just before and after the transition, if any. The real instant is wall - offset and
  // offsets lie within -12h..+14h, so wall - 1 day is always before it and wall + 1 day after it
  // (a half-day window misses the transition in zones such as Pacific/Auckland, UTC+12/+13).
  // Assumes no two transitions within ~2 days, true for every IANA zone.
  const before = tz.offset(wall - DAY_MS);
  const after = tz.offset(wall + DAY_MS);
  const valid = [before, after]
    .map((offset) => wall - offset * MINUTE_MS)
    .filter((instant) => wall - tz.offset(instant) * MINUTE_MS === instant);
  if (valid.length > 0) return new Date(Math.min(...valid));
  // In the gap: keep the pre-transition offset, which lands `gap` minutes later on the clock.
  return new Date(wall - before * MINUTE_MS);
}

/** UTC range [start, end) of a local day: 23, 24 or 25 hours long. */
export function localDayRangeUtc(date: LocalDate, zone: string): { start: Date; end: Date } {
  return { start: wallToUtc(date, 0, zone), end: wallToUtc(date, MINUTES_PER_DAY, zone) };
}

/** Local calendar date of an instant in `zone` (ISO Gregorian, for API/URL/DB). */
export function localDateOf(instant: Date, zone: string): LocalDate {
  const tz = requireZone(zone);
  const ms = instant.getTime();
  return toLocalDateString(ms + tz.offset(ms) * MINUTE_MS);
}

/**
 * Minutes from local 00:00 (0-1439) of an instant in `zone`. Both occurrences of a repeated
 * local time (fall back) give the same minute; skipped local times (spring forward) never occur.
 */
export function localMinuteOf(instant: Date, zone: string): number {
  const tz = requireZone(zone);
  const ms = instant.getTime();
  const local = ms + tz.offset(ms) * MINUTE_MS;
  return Math.floor((((local % DAY_MS) + DAY_MS) % DAY_MS) / MINUTE_MS);
}

/**
 * ISO weekday of a local date string, or of an instant's local date in `zone`.
 * For a string the zone is irrelevant (it already is a local date) but still validated.
 */
export function weekdayOf(date: Date | LocalDate, zone: string): IsoWeekday {
  const local = typeof date === 'string' ? date : localDateOf(date, zone);
  requireZone(zone);
  const day = new Date(requireLocalDate(local)).getUTCDay(); // 0 = Sunday
  return (day === 0 ? 7 : day) as IsoWeekday;
}

/** Calendar arithmetic on local dates (`2026-12-31` + 1 = `2027-01-01`). */
export function addLocalDays(date: LocalDate, days: number): LocalDate {
  return toLocalDateString(requireLocalDate(date) + days * DAY_MS);
}

/**
 * Display locale: Thai with an explicit Buddhist calendar (decisions.md round 2), never the
 * runtime default. The only place dates are formatted for people (UI, email, reports).
 */
const DISPLAY_LOCALE = 'th-TH-u-ca-buddhist';

export type DisplayFormat = 'date' | 'dateLong' | 'time' | 'dateTime';

const FORMAT_OPTIONS: Record<DisplayFormat, Intl.DateTimeFormatOptions> = {
  date: { dateStyle: 'medium' }, // 1 ม.ค. 2570
  dateLong: { dateStyle: 'full' }, // วันศุกร์ที่ 1 มกราคม พ.ศ. 2570
  time: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, // 00:30
  dateTime: { dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' }, // 1 ม.ค. 2570 00:30
};

/** Formats an instant in the shop's zone for people (Thai, Buddhist year). */
export function formatInZone(
  instant: Date,
  zone: string,
  format: DisplayFormat = 'dateTime',
): string {
  requireZone(zone);
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, {
    ...FORMAT_OPTIONS[format],
    timeZone: zone,
  }).format(instant);
}

/** `UTC+7`, `UTC+5:30`, `UTC-4`: the zone's offset at that instant (offsets change with DST). */
export function utcOffsetLabel(instant: Date, zone: string): string {
  const offset = requireZone(zone).offset(instant.getTime());
  const sign = offset < 0 ? '-' : '+';
  const abs = Math.abs(offset);
  const minutes = abs % 60;
  return `UTC${sign}${Math.floor(abs / 60)}${minutes ? `:${String(minutes).padStart(2, '0')}` : ''}`;
}

const CLOCK_TEXT = /^(\d{2}):(\d{2})$/;

/**
 * Minute of day as a 24-hour wall clock, `HH:MM` (0 -> `00:00`, 1440 -> `24:00`). For working
 * hours and breaks, which are wall-clock values with no date (ADR-0004).
 */
export function formatMinuteOfDay(minute: number): string {
  if (!Number.isInteger(minute) || minute < 0 || minute > MINUTES_PER_DAY) {
    throw new RangeError(`minute must be an integer 0-${MINUTES_PER_DAY}`);
  }
  const hh = String(Math.floor(minute / 60)).padStart(2, '0');
  const mm = String(minute % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/** `HH:MM` (00:00-24:00, as `<input type="time">` sends it) -> minute of day; else undefined. */
export function parseMinuteOfDay(text: string): number | undefined {
  const match = CLOCK_TEXT.exec(text.trim());
  if (!match) return undefined;
  const [hours, minutes] = [Number(match[1]), Number(match[2])];
  if (minutes > 59) return undefined;
  const total = hours * 60 + minutes;
  return total > MINUTES_PER_DAY ? undefined : total;
}

/**
 * Formats a shop-local calendar date (`YYYY-MM-DD`, e.g. a day off) for people: Thai, Buddhist
 * year. The date is already local, so it is formatted at noon UTC in UTC (no zone shift).
 */
export function formatLocalDate(
  date: LocalDate,
  format: Extract<DisplayFormat, 'date' | 'dateLong'> = 'date',
): string {
  const noon = new Date(requireLocalDate(date) + DAY_MS / 2);
  return formatInZone(noon, 'UTC', format);
}
