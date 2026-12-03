import type { Metadata } from 'next';
import { th } from '@/i18n/th';
import { listTimeZones } from '@/lib/time';
import { requireTenantPermission } from '@/server/auth/tenant-context';
import { getShopSettings } from '@/server/modules/tenants/service';
import { SettingsForm } from './SettingsForm';

export const metadata: Metadata = { title: `${th.settings.title} - Barber Booking` };

/** S6 shop settings (US-09): name and timezone only; booking time policy is system config. */
export default async function SettingsPage({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  // Staff -> HTTP 403 (app/forbidden.tsx) before anything renders; other shops -> 404.
  const ctx = await requireTenantPermission(tenantSlug, 'settings.manage');

  const settings = await getShopSettings(ctx);
  return (
    <SettingsForm
      slug={settings.slug}
      initial={{ name: settings.name, timezone: settings.timezone }}
      timezoneLocked={settings.timezoneLocked}
      timezones={listTimeZones()}
      nowIso={new Date().toISOString()}
    />
  );
}
