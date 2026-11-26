import type { ReactNode } from 'react';
import { AppShell } from '@/components/app-shell/AppShell';
import { buildNav } from '@/components/app-shell/nav';
import { th } from '@/i18n/th';
import { listUserShops, requireTenantContext } from '@/server/auth/tenant-context';

/**
 * Dashboard shell of one shop. Resolves the context for the menu only: every page under this
 * layout must call `requireTenantContext` itself (layouts and pages render independently; a
 * guard test enforces it).
 */
export default async function TenantLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ tenantSlug: string }>;
}) {
  const { tenantSlug } = await params;
  const ctx = await requireTenantContext(tenantSlug);
  const shops = await listUserShops(ctx.userId);
  const items = buildNav({ slug: ctx.tenant.slug, role: ctx.role, staffId: ctx.staffId });

  return (
    <AppShell
      shopName={ctx.tenant.name}
      roleLabel={th.app.roles[ctx.role]}
      userLabel={ctx.userName}
      items={items}
      showTabBar={ctx.role === 'owner'}
      canSwitchShop={shops.length > 1}
    >
      {children}
    </AppShell>
  );
}
