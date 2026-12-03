import { Alert, Empty } from 'antd';
import { th } from '@/i18n/th';
import { requireTenantContext } from '@/server/auth/tenant-context';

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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      {welcome && <Alert role="status" type="success" showIcon title={th.signup.success} />}
      <div>
        <h1>{isOwner ? t.ownerTitle : t.staffTitle}</h1>
        <p>{t.timezoneNote(ctx.tenant.timezone)}</p>
      </div>
      {unlinkedStaff ? (
        <Alert role="status" type="info" showIcon title={th.app.staffNotLinked} />
      ) : (
        <Empty
          description={
            <>
              {isOwner ? t.ownerEmpty : t.staffEmpty}
              {isOwner && <p>{t.bookingSoon}</p>}
            </>
          }
        />
      )}
    </div>
  );
}
