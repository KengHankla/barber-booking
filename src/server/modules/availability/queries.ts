import { and, eq, lte, gte, inArray, isNull, or } from 'drizzle-orm';
import {
  staffBreaks,
  staffServices,
  staff,
  timeOff,
  workingHours,
  services,
} from '@/server/db/schema';
import type { TenantTx } from '@/server/db/tenant';
import type { TimeOffRange, WeeklyRange } from './types';

export async function loadAvailabilityData(tx: TenantTx, serviceId: string, date: string) {
  const [service] = await tx
    .select({ id: services.id, durationMinutes: services.durationMinutes, active: services.active })
    .from(services)
    .where(and(eq(services.id, serviceId), eq(services.active, true)))
    .limit(1);
  if (!service) return null;

  const staffList = await tx
    .select({ id: staff.id })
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

  // M3 T3.1 will load confirmed appointments and unexpired payment holds here.
  const loadOccupied = () => [] as const;
  return {
    service,
    staffList,
    hours: hours as WeeklyRange[],
    breaks: breaks as WeeklyRange[],
    timeOff: daysOff as TimeOffRange[],
    occupied: loadOccupied(),
  };
}
