import { and, eq, sql } from 'drizzle-orm';
import { hashPassword } from '@/server/auth/password';
import type { Database } from '@/server/db/connection';
import { memberships, staff, tenants, users } from '@/server/db/schema';
import { DEMO_SHOPS } from './tenants';
import { DEMO_ACCOUNTS } from './users';
import { seedCatalog } from './catalog';
import { seedSchedule } from './schedule';

export { DEMO_SHOPS, type DemoShop } from './tenants';
export { DEMO_ACCOUNTS, type DemoAccount } from './users';

export interface SeedSummary {
  shops: number;
  accounts: number;
}

/**
 * Idempotent demo data (system client: no tenant context). Re-running updates names, time zones,
 * roles and resets demo passwords, without duplicating rows.
 */
export async function seedDemo(db: Database): Promise<SeedSummary> {
  // argon2 is slow: hash before the transaction.
  const hashes = new Map<string, string>();
  for (const account of DEMO_ACCOUNTS) {
    hashes.set(account.email, await hashPassword(account.password));
  }

  await db.transaction(async (tx) => {
    const tenantIds = new Map<string, string>();
    for (const shop of DEMO_SHOPS) {
      const [row] = await tx
        .insert(tenants)
        .values(shop)
        .onConflictDoUpdate({
          target: tenants.slug,
          set: { name: shop.name, timezone: shop.timezone, updatedAt: sql`now()` },
        })
        .returning({ id: tenants.id });
      tenantIds.set(shop.slug, row!.id);
    }

    for (const account of DEMO_ACCOUNTS) {
      const tenantId = tenantIds.get(account.shopSlug)!;
      const [user] = await tx
        .insert(users)
        .values({
          email: account.email,
          name: account.name,
          passwordHash: hashes.get(account.email)!,
        })
        .onConflictDoUpdate({
          target: users.email,
          set: {
            name: account.name,
            passwordHash: hashes.get(account.email)!,
            updatedAt: sql`now()`,
          },
        })
        .returning({ id: users.id });
      const userId = user!.id;

      await tx
        .insert(memberships)
        .values({ tenantId, userId, role: account.role })
        .onConflictDoUpdate({
          target: [memberships.tenantId, memberships.userId],
          set: { role: account.role, updatedAt: sql`now()` },
        });

      if (account.providerName) {
        const [existing] = await tx
          .select({ id: staff.id })
          .from(staff)
          .where(and(eq(staff.tenantId, tenantId), eq(staff.userId, userId)))
          .limit(1);
        if (existing) {
          await tx
            .update(staff)
            .set({ displayName: account.providerName, active: true })
            .where(eq(staff.id, existing.id));
        } else {
          await tx.insert(staff).values({ tenantId, userId, displayName: account.providerName });
        }
      }
    }

    for (const shop of DEMO_SHOPS) {
      await seedCatalog(tx, tenantIds.get(shop.slug)!, shop.slug);
    }
    for (const shop of DEMO_SHOPS) {
      await seedSchedule(tx, tenantIds.get(shop.slug)!, shop.slug, shop.timezone, new Date());
    }
  });

  return { shops: DEMO_SHOPS.length, accounts: DEMO_ACCOUNTS.length };
}
