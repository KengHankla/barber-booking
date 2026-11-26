import ui from '@/components/ui/ui.module.css';
import { th } from '@/i18n/th';
import { requireTenantContext } from '@/server/auth/tenant-context';
import styles from '@/app/app/app.module.css';

/**
 * D1 dashboard home. Appointments arrive in M3; until then it shows the empty state, the shop
 * zone note and, for a staff account without a provider row, the "not linked" notice.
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
  const isOwner = ctx.role === 'owner';
  const unlinkedStaff = !isOwner && ctx.staffId === null;
  const t = th.app.dashboard;

  return (
    <div className={styles.stack}>
      {welcome && (
        <div role="status" className={ui.successAlert}>
          {th.signup.success}
        </div>
      )}
      <div>
        <h1 className={styles.title}>{isOwner ? t.ownerTitle : t.staffTitle}</h1>
        <p className={styles.meta}>{t.timezoneNote(ctx.tenant.timezone)}</p>
      </div>
      {unlinkedStaff ? (
        <div role="status" className={ui.info}>
          {th.app.staffNotLinked}
        </div>
      ) : (
        <div className={styles.empty}>
          <p>{isOwner ? t.ownerEmpty : t.staffEmpty}</p>
          {isOwner && <p className={styles.meta}>{t.bookingSoon}</p>}
        </div>
      )}
    </div>
  );
}
