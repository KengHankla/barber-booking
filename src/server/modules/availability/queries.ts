import { and, eq, lte, gte, inArray, isNull, or, lt, gt } from 'drizzle-orm';
import {
  staffBreaks,
  staffServices,
  staff,
  timeOff,
  workingHours,
  services,
  appointments,
} from '@/server/db/schema';
import type { TenantTx } from '@/server/db/tenant';
import { localDayRangeUtc } from '@/lib/time';
import type { TimeOffRange, WeeklyRange } from './types';

export async function loadAvailabilityData(
  tx: TenantTx,
  serviceId: string,
  date: string,
  timezone: string,
  now = new Date(),
) {
  const [service] = await tx
    .select({
      id: services.id,
      name: services.name,
      durationMinutes: services.durationMinutes,
      priceMinor: services.priceMinor,
      depositMinor: services.depositMinor,
      active: services.active,
    })
    .from(services)
    .where(and(eq(services.id, serviceId), eq(services.active, true)))
    .limit(1);
  if (!service) return null;

  const staffList = await tx
    .select({ id: staff.id, displayName: staff.displayName, sortOrder: staff.sortOrder })
    .from(staff)
    .innerJoin(staffServices, eq(staffServices.staffId, staff.id))
    .where(and(eq(staffServices.serviceId, serviceId), eq(staff.active, true)))
    .orderBy(staff.sortOrder, staff.displayName, staff.id);
  const ids = staffList.map((s) => s.id);
  const hours = ids.length
    ? await tx
        .select({
          staffId: workingHours.staffId,
          weekday: workingHours.weekday,
          startMinute: workingHours.startMinute,
          endMinute: workingHours.endMinute,
        })
        .from(workingHours)
        .where(inArray(workingHours.staffId, ids))
    : [];
  const breaks = ids.length
    ? await tx
        .select({
          staffId: staffBreaks.staffId,
          weekday: staffBreaks.weekday,
          startMinute: staffBreaks.startMinute,
          endMinute: staffBreaks.endMinute,
        })
        .from(staffBreaks)
        .where(inArray(staffBreaks.staffId, ids))
    : [];
  const daysOff = await tx
    .select({ staffId: timeOff.staffId, startDate: timeOff.startDate, endDate: timeOff.endDate })
    .from(timeOff)
    .where(
      and(
        lte(timeOff.startDate, date),
        gte(timeOff.endDate, date),
        ids.length
          ? or(isNull(timeOff.staffId), inArray(timeOff.staffId, ids))
          : isNull(timeOff.staffId),
      ),
    );

  const { start: dayStart, end: dayEnd } = localDayRangeUtc(date, timezone);
  const occupied = ids.length
    ? await tx
        .select({
          staffId: appointments.staffId,
          startsAt: appointments.startsAt,
          endsAt: appointments.endsAt,
          status: appointments.status,
          holdExpiresAt: appointments.holdExpiresAt,
        })
        .from(appointments)
        .where(
          and(
            inArray(appointments.staffId, ids),
            lt(appointments.startsAt, dayEnd),
            gt(appointments.endsAt, dayStart),
            or(
              eq(appointments.status, 'confirmed'),
              and(
                eq(appointments.status, 'pending_payment'),
                or(isNull(appointments.holdExpiresAt), gt(appointments.holdExpiresAt, now)),
              ),
            ),
          ),
        )
    : [];
  return {
    service,
    staffList,
    hours: hours as WeeklyRange[],
    breaks: breaks as WeeklyRange[],
    timeOff: daysOff as TimeOffRange[],
    occupied,
  };
}
