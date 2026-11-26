import { z } from 'zod';
import { th } from '@/i18n/th';
import { addLocalDays, isLocalDate, parseMinuteOfDay } from '@/lib/time';
import { validateWeeklySchedule, type ScheduleIssueCode } from './validation';

/**
 * Input validation for the schedule module (US-07 weekly hours/breaks, US-08 days off). Safe to
 * import from client components. Every schema is idempotent (its output parses to itself),
 * because tenantAction validates and the service validates again.
 */

export const MAX_RANGES_PER_DAY = 6;
export const TIME_OFF_MAX_DAYS = 366;
export const TIME_OFF_REASON_MAX_LENGTH = 200;
const MAX_IDS = 200;

const ts = th.schedule.errors;
const tt = th.timeOff.errors;

/** `HH:MM` (00:00-24:00) or a minute number; the range rules run in validateWeeklySchedule. */
const minuteSchema = z.union([z.string(), z.number()]).transform((value, ctx) => {
  if (typeof value === 'number') return value;
  const minute = parseMinuteOfDay(value);
  if (minute === undefined) {
    ctx.addIssue({ code: 'custom', message: ts.timeFormat });
    return z.NEVER;
  }
  return minute;
});

const rangeSchema = z.object({ startMinute: minuteSchema, endMinute: minuteSchema });

const daySchema = z.object({
  weekday: z.number().int().min(1).max(7),
  shifts: z.array(rangeSchema).max(MAX_RANGES_PER_DAY, { error: ts.tooMany }),
  breaks: z.array(rangeSchema).max(MAX_RANGES_PER_DAY, { error: ts.tooMany }),
});

const ISSUE_MESSAGE: Record<ScheduleIssueCode, string> = {
  outOfDay: ts.timeFormat,
  startBeforeEnd: ts.startBeforeEnd,
  shiftOverlap: ts.shiftOverlap,
  breakOverlap: ts.breakOverlap,
  breakOutsideShift: ts.breakOutsideShift,
  duplicateDay: ts.duplicateDay,
};

/** A week: up to 7 days; a weekday that is absent or has no shifts is closed. */
export const weeklyScheduleSchema = z
  .array(daySchema)
  .max(7)
  .superRefine((days, ctx) => {
    for (const issue of validateWeeklySchedule(days)) {
      ctx.addIssue({ code: 'custom', path: issue.path, message: ISSUE_MESSAGE[issue.code] });
    }
  });

export const saveScheduleSchema = z.object({ staffId: z.uuid(), days: weeklyScheduleSchema });
export type SaveScheduleInput = z.input<typeof saveScheduleSchema>;
export type WeeklySchedule = z.output<typeof weeklyScheduleSchema>;

/** "Copy to other providers" (T2.4): the source's SAVED schedule replaces each target's. */
export const copyScheduleSchema = z
  .object({
    fromStaffId: z.uuid(),
    toStaffIds: z
      .array(z.uuid())
      .min(1, { error: th.schedule.copyNoTarget })
      .max(MAX_IDS)
      .transform((ids) => [...new Set(ids)]),
  })
  .refine((input) => !input.toStaffIds.includes(input.fromStaffId), {
    path: ['toStaffIds'],
    error: ts.sameStaff,
  });

// Days off (US-08)

const localDateSchema = z
  .string({ error: tt.dateInvalid })
  .refine((value) => isLocalDate(value), { error: tt.dateInvalid });

/** Shop-local dates, inclusive. `staffId: null` = the whole shop is closed. */
export const createTimeOffSchema = z
  .object({
    staffId: z.uuid().nullable(),
    startDate: localDateSchema,
    endDate: localDateSchema,
    reason: z
      .string()
      .trim()
      .max(TIME_OFF_REASON_MAX_LENGTH, { error: tt.reasonTooLong(TIME_OFF_REASON_MAX_LENGTH) })
      .optional(),
  })
  .superRefine((input, ctx) => {
    // Zod may run this even when a date failed its own check: those already have a message.
    if (!isLocalDate(input.startDate) || !isLocalDate(input.endDate)) return;
    // ISO dates compare correctly as strings.
    if (input.endDate < input.startDate) {
      ctx.addIssue({ code: 'custom', path: ['endDate'], message: tt.endBeforeStart });
    } else if (input.endDate > addLocalDays(input.startDate, TIME_OFF_MAX_DAYS - 1)) {
      ctx.addIssue({ code: 'custom', path: ['endDate'], message: tt.tooLong(TIME_OFF_MAX_DAYS) });
    }
  });
export type CreateTimeOffInput = z.input<typeof createTimeOffSchema>;

export const deleteTimeOffSchema = z.object({ timeOffId: z.uuid() });
