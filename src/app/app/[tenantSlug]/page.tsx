import { LogoutButton } from '@/components/LogoutButton';
import ui from '@/components/ui/ui.module.css';
import { th } from '@/i18n/th';
import { requireTenantContext } from '@/server/auth/tenant-context';
import styles from '@/app/app/app.module.css';

/**
 * Dashboard entry of a shop. Minimal placeholder for M1 auth: proves login -> own shop,
 * other shop -> 404, logged out -> /login. The real shell (nav by role) comes in T1.9.
 */
export default async function TenantDashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { tenantSlug } = await params;
  const ctx = await requireTenantContext(tenantSlug);
  const welcome = (await searchParams).welcome === '1';

  return (
    <main id="main" className={styles.page}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>{ctx.tenant.name}</h1>
          <p className={styles.meta}>
            {th.app.roles[ctx.role]} · {ctx.tenant.timezone}
          </p>
        </div>
        <LogoutButton />
      </div>
      {welcome && (
        <div role="status" className={ui.successAlert}>
          {th.signup.success}
        </div>
      )}
      {ctx.role === 'staff' && ctx.staffId === null && (
        <div role="status" className={ui.info}>
          {th.app.staffNotLinked}
        </div>
      )}
    </main>
  );
}
