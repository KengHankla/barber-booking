import type { Metadata } from 'next';
import { th } from '@/i18n/th';
import { requireTenantPermission } from '@/server/auth/tenant-context';
import { listStaff } from '@/server/modules/catalog/service';
import { StaffPanel } from './StaffPanel';

export const metadata: Metadata = { title: `${th.staff.title} - Barber Booking` };

/**
 * S2 providers part (US-06, T2.3): add a provider without an account, rename, open/close,
 * link/unlink to a member of the shop, choose the services each one does.
 */
export default async function StaffPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  // Staff -> HTTP 403 (app/forbidden.tsx) before anything renders; other shops -> 404.
  const ctx = await requireTenantPermission(tenantSlug, 'catalog.manage');

  const overview = await listStaff(ctx);
  return <StaffPanel slug={ctx.tenant.slug} {...overview} />;
}
