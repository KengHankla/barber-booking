import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import ui from '@/components/ui/ui.module.css';
import { th } from '@/i18n/th';
import { requireTenantPermission } from '@/server/auth/tenant-context';
import { listScheduleStaff } from '@/server/modules/schedule/service';
import styles from '@/app/app/manage.module.css';

export const metadata: Metadata = { title: `${th.schedule.title} - Barber Booking` };

/**
 * S3 entry from the menu ("เวลาทำการ"): hours are per provider, so open the first provider's
 * schedule (`/staff/{id}/schedule`, T2.4); the page there has the provider picker.
 */
export default async function HoursPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  // Staff -> HTTP 403 (app/forbidden.tsx) before anything renders; other shops -> 404.
  const ctx = await requireTenantPermission(tenantSlug, 'schedule.manage');

  const providers = await listScheduleStaff(ctx);
  const first = providers.find((p) => p.active) ?? providers[0];
  const base = `/app/${encodeURIComponent(ctx.tenant.slug)}`;
  if (first) redirect(`${base}/staff/${first.id}/schedule`);

  return (
    <div className={styles.stack}>
      <h1 className={styles.title}>{th.schedule.title}</h1>
      <p className={styles.meta}>{th.schedule.noStaff}</p>
      <div>
        <Link className={ui.primary} href={`${base}/staff`}>
          {th.schedule.goToStaff}
        </Link>
      </div>
    </div>
  );
}
