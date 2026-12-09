import { and, asc, eq, gt, lt } from 'drizzle-orm';
import { localDayRangeUtc, type LocalDate } from '@/lib/time';
import { appointments, staff } from '@/server/db/schema';
import type { TenantTx } from '@/server/db/tenant';
import { occupiesUpcomingSlot } from '@/server/modules/appointments/occupancy';

export interface TimeOffConflict {
  referenceCode: string;
  startsAt: Date;
  endsAt: Date;
  serviceName: string;
  staffName: string;
  customerName: string;
}

export async function findTimeOffConflicts(
  tx: TenantTx,
  {
    startDate,
    endDate,
    staffId,
  }: { startDate: LocalDate; endDate: LocalDate; staffId: string | null },
  timezone: string,
  now: Date,
): Promise<TimeOffConflict[]> {
  const { start } = localDayRangeUtc(startDate, timezone);
  const { end } = localDayRangeUtc(endDate, timezone);
  return tx
    .select({
      referenceCode: appointments.referenceCode,
      startsAt: appointments.startsAt,
      endsAt: appointments.endsAt,
      serviceName: appointments.serviceName,
      staffName: staff.displayName,
      customerName: appointments.customerName,
    })
    .from(appointments)
    .innerJoin(
      staff,
      and(eq(staff.tenantId, appointments.tenantId), eq(staff.id, appointments.staffId)),
    )
    .where(
      and(
        occupiesUpcomingSlot(now),
        lt(appointments.startsAt, end),
        gt(appointments.endsAt, start),
        staffId === null ? undefined : eq(appointments.staffId, staffId),
      ),
    )
    .orderBy(asc(appointments.startsAt), asc(appointments.referenceCode));
}
