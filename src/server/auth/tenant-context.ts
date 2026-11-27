import { asc, eq } from 'drizzle-orm';
import { forbidden, notFound } from 'next/navigation';
import { cache } from 'react';
import { z } from 'zod';
import { memberships, tenants, type MemberRole } from '@/server/db/schema';
import { getSystemDb } from '@/server/db/system';
import type { TenantContext } from '@/server/modules/_shared/context';
import { loadMemberContext } from '@/server/modules/memberships/queries';
import { findTenantBySlug, type TenantIdentity } from '@/server/modules/tenants/lookup';
import { can, type Action } from './policy';
import { requireSessionUserId } from './session';

/**
 * Dashboard tenant context (architecture.md section 5, layer 1): the shop comes from the
 * `{tenantSlug}` in the path, the role from the membership row in the DB, on every request.
 */

export interface ResolvedTenantContext extends TenantContext {
  readonly userId: string;
  readonly role: MemberRole;
  readonly staffId: string | null;
  readonly userName: string;
  readonly tenant: TenantIdentity;
}

const slugShape = z.string().min(3).max(40);

/** null = no such shop or not a member (callers answer 404, never 403, to hide existence). */
export async function resolveTenantContext(
  userId: string,
  slug: string,
): Promise<ResolvedTenantContext | null> {
  if (!slugShape.safeParse(slug).success || !z.uuid().safeParse(userId).success) return null;
  const tenant = await findTenantBySlug(slug);
  if (!tenant) return null;
  const member = await loadMemberContext(tenant.id, userId);
  if (!member) return null;
  return {
    tenantId: tenant.id,
    userId,
    role: member.role,
    staffId: member.staffId,
    userName: member.userName,
    tenant,
  };
}

/**
 * For pages under `/app/{tenantSlug}`: not logged in -> redirect to /login; not a member (or no
 * such shop) -> 404.
 */
export const requireTenantContext = cache(async (slug: string): Promise<ResolvedTenantContext> => {
  // cache(): layout and page of one request share a single lookup (fresh per request).
  const userId = await requireSessionUserId(`/app/${encodeURIComponent(slug)}`);
  const ctx = await resolveTenantContext(userId, slug);
  if (!ctx) notFound();
  return ctx;
});

/**
 * For pages that need a permission (e.g. Owner-only): like `requireTenantContext`, then HTTP 403
 * via `forbidden()` (experimental.authInterrupts, rendered by app/app/forbidden.tsx) before anything
 * renders. Not a member keeps answering 404.
 */
export async function requireTenantPermission(
  slug: string,
  action: Action,
): Promise<ResolvedTenantContext> {
  const ctx = await requireTenantContext(slug);
  if (!can(ctx, action)) forbidden();
  return ctx;
}

export interface UserShop {
  slug: string;
  name: string;
  role: MemberRole;
}

/** Shops the user belongs to (for `/app`). Cross-tenant by nature, so the system client. */
export async function listUserShops(userId: string): Promise<UserShop[]> {
  return getSystemDb()
    .select({ slug: tenants.slug, name: tenants.name, role: memberships.role })
    .from(memberships)
    .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
    .where(eq(memberships.userId, userId))
    .orderBy(asc(tenants.name));
}
