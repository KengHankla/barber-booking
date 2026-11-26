import { eq } from 'drizzle-orm';
import { memberships, staff, type MemberRole } from '@/server/db/schema';
import { withTenant, type TenantTx } from '@/server/db/tenant';

/**
 * Membership queries. Run inside a tenant transaction: RLS already limits rows to the tenant, so
 * filtering by user is enough.
 */

export interface MemberContext {
  role: MemberRole;
  /** The provider row linked to this user in the tenant; null if not linked. */
  staffId: string | null;
}

export async function findMemberContext(
  tx: TenantTx,
  userId: string,
): Promise<MemberContext | null> {
  const [membership] = await tx
    .select({ role: memberships.role })
    .from(memberships)
    .where(eq(memberships.userId, userId))
    .limit(1);
  if (!membership) return null;
  // Partial unique (tenant_id, user_id) on staff: at most one row.
  const [provider] = await tx
    .select({ id: staff.id })
    .from(staff)
    .where(eq(staff.userId, userId))
    .limit(1);
  return { role: membership.role, staffId: provider?.id ?? null };
}

/** Membership of `userId` in `tenantId`, loaded fresh (role changes apply on the next request). */
export function loadMemberContext(tenantId: string, userId: string): Promise<MemberContext | null> {
  return withTenant({ tenantId }, (tx) => findMemberContext(tx, userId));
}
