import { eq } from 'drizzle-orm';
import type { Database } from '@/server/db/connection';
import { tenants } from '@/server/db/schema';
import { getSystemDb } from '@/server/db/system';

/**
 * Slug -> tenant resolution before any tenant context exists (architecture.md section 5).
 * SYSTEM client (bypasses RLS), so it returns only the public identity of a shop. Callers must
 * then use `withTenant({ tenantId })` for business data.
 */

export type LookupDb = Database;

export interface TenantIdentity {
  id: string;
  slug: string;
  name: string;
  timezone: string;
}

/** Case-insensitive (slug is citext). */
export async function findTenantBySlug(
  slug: string,
  db: LookupDb = getSystemDb(),
): Promise<TenantIdentity | null> {
  const [row] = await db
    .select({ id: tenants.id, slug: tenants.slug, name: tenants.name, timezone: tenants.timezone })
    .from(tenants)
    .where(eq(tenants.slug, slug))
    .limit(1);
  return row ?? null;
}
