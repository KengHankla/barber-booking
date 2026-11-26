import type { Metadata } from 'next';
import { th } from '@/i18n/th';
import { localDateOf } from '@/lib/time';
import { requireTenantPermission } from '@/server/auth/tenant-context';
import { listTimeOff } from '@/server/modules/schedule/service';
import { TimeOffPanel } from './TimeOffPanel';

export const metadata: Metadata = { title: `${th.timeOff.title} - Barber Booking` };

/** S4 days off (US-08 except the clash warning, which is T3.7): whole shop or one provider. */
export default async function TimeOffPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  // Staff -> HTTP 403 (app/forbidden.tsx) before anything renders; other shops -> 404.
  const ctx = await requireTenantPermission(tenantSlug, 'schedule.manage');

  // "Today" is the shop's date, not the server's or the device's (screens.md S4).
  const today = localDateOf(new Date(), ctx.tenant.timezone);
  const { entries, staff } = await listTimeOff(ctx, { fromDate: today });
  return <TimeOffPanel slug={ctx.tenant.slug} today={today} entries={entries} staff={staff} />;
}
