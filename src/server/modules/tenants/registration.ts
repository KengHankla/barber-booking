import type { Database } from '@/server/db/connection';
import { memberships, tenants, users } from '@/server/db/schema';
import { getSystemDb } from '@/server/db/system';

/**
 * Creates a shop with its owner (US-01). Uses the SYSTEM client because no tenant context exists
 * yet and `app_rw` has no INSERT on tenants/users (migration 0002). On the system-client
 * allowlist in eslint.config.mjs; keep this file limited to signup writes.
 */

/** DB handle for registration: the system client by default, a test handle in integration. */
export type RegistrationDb = Database;

export interface NewShopWithOwner {
  shopName: string;
  slug: string;
  timezone: string;
  ownerName: string;
  email: string;
  passwordHash: string;
}

/**
 * One transaction: tenant -> user -> owner membership. Any failure (e.g. unique violation on
 * tenants_slug_key or users_email_key) rolls back all three, so no orphan rows remain.
 */
export function insertShopWithOwner(
  input: NewShopWithOwner,
  db: RegistrationDb = getSystemDb(),
): Promise<{ tenantId: string; userId: string }> {
  return db.transaction(async (tx) => {
    const [tenant] = await tx
      .insert(tenants)
      .values({ slug: input.slug, name: input.shopName, timezone: input.timezone })
      .returning({ id: tenants.id });
    const [user] = await tx
      .insert(users)
      .values({ email: input.email, name: input.ownerName, passwordHash: input.passwordHash })
      .returning({ id: users.id });
    const tenantId = tenant!.id;
    const userId = user!.id;
    await tx.insert(memberships).values({ tenantId, userId, role: 'owner' });
    return { tenantId, userId };
  });
}
