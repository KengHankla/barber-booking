import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { th } from '@/i18n/th';
import { isAppError } from '@/lib/errors';
import { utcOffsetLabel } from '@/lib/time';
import { requireTenantPermission } from '@/server/auth/tenant-context';
import { getStaffSchedule, type StaffSchedule } from '@/server/modules/schedule/service';
import { ScheduleEditor } from './ScheduleEditor';

export const metadata: Metadata = { title: `${th.schedule.title} - Barber Booking` };

/** S3 weekly hours and breaks of one provider (US-07, T2.4), in the shop's time zone. */
export default async function StaffSchedulePage({
  params,
}: {
  params: Promise<{ tenantSlug: string; staffId: string }>;
}) {
  const { tenantSlug, staffId } = await params;
  // Staff -> HTTP 403 (app/forbidden.tsx) before anything renders; other shops -> 404.
  const ctx = await requireTenantPermission(tenantSlug, 'schedule.manage');

  let schedule: StaffSchedule;
  try {
    schedule = await getStaffSchedule(ctx, staffId);
  } catch (error) {
    // A provider of another shop (or no such id) looks exactly like a missing page.
    if (isAppError(error, 'NOT_FOUND')) notFound();
    throw error;
  }
  const zone = ctx.tenant.timezone;
  return (
    <ScheduleEditor
      // Remount on provider change so the form starts from that provider's saved week.
      key={staffId}
      slug={ctx.tenant.slug}
      zoneNote={th.schedule.zoneNote(zone, utcOffsetLabel(new Date(), zone))}
      {...schedule}
    />
  );
}
