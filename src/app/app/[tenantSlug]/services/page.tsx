import type { Metadata } from 'next';
import { th } from '@/i18n/th';
import { requireTenantPermission } from '@/server/auth/tenant-context';
import { listServices } from '@/server/modules/catalog/service';
import { ServicesPanel } from './ServicesPanel';

export const metadata: Metadata = { title: `${th.services.title} - Barber Booking` };

/** S1 services (US-05): add, edit, open/close. Closing never deletes (booked appointments stay). */
export default async function ServicesPage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  // Staff -> HTTP 403 (app/forbidden.tsx) before anything renders; other shops -> 404.
  const ctx = await requireTenantPermission(tenantSlug, 'catalog.manage');

  const { currency, services } = await listServices(ctx);
  return <ServicesPanel slug={ctx.tenant.slug} currency={currency} services={services} />;
}
