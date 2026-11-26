import { MINUTES_PER_DAY } from '@/lib/time';

/**
 * Weekly schedule rules (US-07 AC3, T2.4), pure. The database already refuses a range with
 * start >= end and overlapping ranges of one kind (CHECK + EXCLUDE, migration 0004), but "a break
 * lies inside working time" spans rows, so it is checked here (schema.md staff_breaks). Checking
 * everything here also gives the owner one Thai message per bad row instead of a DB error.
 *
 * Ranges are half-open `[start, end)` in minutes from local 00:00; 1440 = 24:00. Touching ranges
 * (09:00-12:00 and 12:00-15:00) do not overlap.
 */

export interface TimeRange {
  startMinute: number;
  endMinute: number;
}

export interface DaySchedule {
  /** ISO weekday, 1 = Monday ... 7 = Sunday. */
  weekday: number;
  shifts: TimeRange[];
  breaks: TimeRange[];
}

export type ScheduleIssueCode =
  | 'outOfDay'
  | 'startBeforeEnd'
  | 'shiftOverlap'
  | 'breakOverlap'
  | 'breakOutsideShift'
  | 'duplicateDay';

export interface ScheduleIssue {
  /** Path inside the `days` array, e.g. `[0, 'breaks', 1]`. */
  path: (string | number)[];
  code: ScheduleIssueCode;
}

const inDay = (m: number) => Number.isInteger(m) && m >= 0 && m <= MINUTES_PER_DAY;

function rangeIssue(range: TimeRange): ScheduleIssueCode | undefined {
  if (!inDay(range.startMinute) || !inDay(range.endMinute)) return 'outOfDay';
  if (range.startMinute >= range.endMinute) return 'startBeforeEnd';
  return undefined;
}

/** Indexes of ranges that overlap an earlier-starting (or earlier-listed) valid range. */
function overlapping(ranges: TimeRange[], valid: boolean[]): number[] {
  const order = ranges
    .map((range, index) => ({ range, index }))
    .filter(({ index }) => valid[index])
    .sort((a, b) => a.range.startMinute - b.range.startMinute || a.index - b.index);
  const hits: number[] = [];
  let reach = -1;
  for (const { range, index } of order) {
    if (range.startMinute < reach) hits.push(index);
    reach = Math.max(reach, range.endMinute);
  }
  return hits.sort((a, b) => a - b);
}

/** Valid shifts merged into continuous blocks (touching shifts join). */
function workingBlocks(shifts: TimeRange[], valid: boolean[]): TimeRange[] {
  const sorted = shifts
    .filter((_, i) => valid[i])
    .map((s) => ({ ...s }))
    .sort((a, b) => a.startMinute - b.startMinute);
  const blocks: TimeRange[] = [];
  for (const shift of sorted) {
    const last = blocks.at(-1);
    if (last && shift.startMinute <= last.endMinute) {
      last.endMinute = Math.max(last.endMinute, shift.endMinute);
    } else {
      blocks.push(shift);
    }
  }
  return blocks;
}

function validateDay(day: DaySchedule, dayIndex: number): ScheduleIssue[] {
  const issues: ScheduleIssue[] = [];
  const check = (kind: 'shifts' | 'breaks') =>
    day[kind].map((range, i) => {
      const code = rangeIssue(range);
      if (code) issues.push({ path: [dayIndex, kind, i], code });
      return code === undefined;
    });

  const validShifts = check('shifts');
  for (const i of overlapping(day.shifts, validShifts)) {
    issues.push({ path: [dayIndex, 'shifts', i], code: 'shiftOverlap' });
  }

  const validBreaks = check('breaks');
  const blocks = workingBlocks(day.shifts, validShifts);
  day.breaks.forEach((b, i) => {
    if (!validBreaks[i]) return;
    const inside = blocks.some((w) => b.startMinute >= w.startMinute && b.endMinute <= w.endMinute);
    if (!inside) issues.push({ path: [dayIndex, 'breaks', i], code: 'breakOutsideShift' });
  });
  for (const i of overlapping(day.breaks, validBreaks)) {
    issues.push({ path: [dayIndex, 'breaks', i], code: 'breakOverlap' });
  }
  return issues;
}

/** All problems of a weekly schedule; empty = may be saved. */
export function validateWeeklySchedule(days: readonly DaySchedule[]): ScheduleIssue[] {
  const issues: ScheduleIssue[] = [];
  const seen = new Set<number>();
  days.forEach((day, index) => {
    if (seen.has(day.weekday)) issues.push({ path: [index, 'weekday'], code: 'duplicateDay' });
    seen.add(day.weekday);
    issues.push(...validateDay(day, index));
  });
  return issues;
}
