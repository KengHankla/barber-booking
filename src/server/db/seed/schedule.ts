import { and, eq, inArray } from 'drizzle-orm';
import { addLocalDays, localDateOf, weekdayOf } from '@/lib/time';
import type { Database } from '@/server/db/connection';
import { staff, staffBreaks, timeOff, workingHours } from '@/server/db/schema';
import type { DaySchedule } from '@/server/modules/schedule/validation';

type SeedTx = Parameters<Parameters<Database['transaction']>[0]>[0];

const HOURS = [
  [
    { day: 1, start: 540, end: 720 },
    { day: 1, start: 780, end: 1080 },
    { day: 2, start: 540, end: 720 },
    { day: 2, start: 780, end: 1080 },
    { day: 3, start: 600, end: 1080 },
    { day: 4, start: 540, end: 720 },
    { day: 4, start: 780, end: 1080 },
    { day: 5, start: 540, end: 1080 },
    { day: 6, start: 600, end: 960 },
  ],
  [
    { day: 1, start: 600, end: 1080 },
    { day: 2, start: 540, end: 720 },
    { day: 2, start: 780, end: 1080 },
    { day: 3, start: 540, end: 1080 },
    { day: 4, start: 600, end: 1080 },
    { day: 5, start: 540, end: 720 },
    { day: 5, start: 780, end: 1080 },
    { day: 6, start: 540, end: 960 },
  ],
  [
    { day: 1, start: 540, end: 1020 },
    { day: 2, start: 600, end: 1080 },
    { day: 3, start: 540, end: 720 },
    { day: 3, start: 780, end: 1080 },
    { day: 4, start: 540, end: 1020 },
    { day: 5, start: 600, end: 1080 },
    { day: 6, start: 600, end: 960 },
  ],
] as const;

/** Weekly schedules written by this seed, using the same shape as the app validator. */
export const SEEDED_WEEKLY_SCHEDULES: DaySchedule[][] = HOURS.map((ranges) =>
  Array.from({ length: 7 }, (_, index) => {
    const weekday = index + 1;
    const shifts = ranges
      .filter((range) => range.day === weekday)
      .map((range) => ({ startMinute: range.start, endMinute: range.end }));
    const lunch = { startMinute: 720, endMinute: 780 };
    return {
      weekday,
      shifts,
      breaks: shifts.some(
        (shift) => lunch.startMinute >= shift.startMinute && lunch.endMinute <= shift.endMinute,
      )
        ? [lunch]
        : [],
    };
  }),
);

export async function seedSchedule(
  tx: SeedTx,
  tenantId: string,
  slug: string,
  timezone: string,
  now: Date,
) {
  const providers = await tx
    .select({ id: staff.id, displayName: staff.displayName })
    .from(staff)
    .where(and(eq(staff.tenantId, tenantId), eq(staff.active, true)))
    .orderBy(staff.sortOrder, staff.displayName);
  if (providers.length < 3) throw new Error(`Expected three demo providers for ${slug}`);

  const providerIds = providers.slice(0, 3).map((provider) => provider.id);
  await tx
    .delete(workingHours)
    .where(and(eq(workingHours.tenantId, tenantId), inArray(workingHours.staffId, providerIds)));
  await tx
    .delete(staffBreaks)
    .where(and(eq(staffBreaks.tenantId, tenantId), inArray(staffBreaks.staffId, providerIds)));
  for (const [index, provider] of providers.slice(0, 3).entries()) {
    for (const range of HOURS[index]!) {
      await tx.insert(workingHours).values({
        tenantId,
        staffId: provider.id,
        weekday: range.day,
        startMinute: range.start,
        endMinute: range.end,
      });
    }
    for (const day of SEEDED_WEEKLY_SCHEDULES[index]!) {
      for (const lunch of day.breaks) {
        await tx.insert(staffBreaks).values({
          tenantId,
          staffId: provider.id,
          weekday: day.weekday,
          startMinute: lunch.startMinute,
          endMinute: lunch.endMinute,
        });
      }
    }
  }

  const today = localDateOf(now, timezone);
  const shopDay = addLocalDays(today, 7);
  const leaveStart = addLocalDays(today, 12);
  const leaveEnd = addLocalDays(leaveStart, 1);
  // Remove only rows owned by this seed so moving dates never accumulates stale demo time off.
  await tx
    .delete(timeOff)
    .where(
      and(
        eq(timeOff.tenantId, tenantId),
        inArray(timeOff.reason, ['Demo: shop holiday', 'Demo: provider leave']),
      ),
    );
  await tx.insert(timeOff).values([
    { tenantId, staffId: null, startDate: shopDay, endDate: shopDay, reason: 'Demo: shop holiday' },
    {
      tenantId,
      staffId: providerIds[2]!,
      startDate: leaveStart,
      endDate: leaveEnd,
      reason: 'Demo: provider leave',
    },
  ]);

  // Validate date/zone conversions through the shared time module used by the slot engine.
  weekdayOf(shopDay, timezone);
}
