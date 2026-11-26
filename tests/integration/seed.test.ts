import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authenticate } from '@/server/auth/login';
import { resolveTenantContext } from '@/server/auth/tenant-context';
import { DEMO_ACCOUNTS, DEMO_SHOPS, seedDemo } from '@/server/db/seed';
import { connectSystem, truncateAll } from './helpers';

/** T1.13: demo seed is idempotent and every demo account can log in. */
const system = connectSystem();

beforeAll(async () => {
  await truncateAll(system.db);
  await seedDemo(system.db);
  await seedDemo(system.db); // second run must not duplicate anything
});

afterAll(async () => {
  await system.close();
});

describe('seedDemo', () => {
  it('creates two shops in different zones, each with one owner and one staff account', async () => {
    const [counts] = await system.db.execute<Record<string, number>>(sql`
      select (select count(*)::int from tenants) as tenants,
             (select count(*)::int from users) as users,
             (select count(*)::int from memberships) as memberships,
             (select count(*)::int from staff where user_id is not null) as linked_staff`);
    expect(counts).toEqual({ tenants: 2, users: 4, memberships: 4, linked_staff: 2 });

    const zones = await system.db.execute<{ slug: string; timezone: string }>(
      sql`select slug::text, timezone from tenants order by slug`,
    );
    expect(zones.map((z) => z.timezone).sort()).toEqual(['Asia/Bangkok', 'Pacific/Auckland']);
    expect(DEMO_SHOPS.map((s) => s.timezone).sort()).toEqual(['Asia/Bangkok', 'Pacific/Auckland']);
  });

  it.each(DEMO_ACCOUNTS.map((a) => [a.email, a] as const))(
    '%s logs in and lands in its shop with the right role',
    async (_email, account) => {
      const login = await authenticate(
        { email: account.email, password: account.password, ip: '127.0.0.1' },
        { db: system.db },
      );
      expect(login.ok).toBe(true);
      if (!login.ok) return;
      const ctx = await resolveTenantContext(login.userId, account.shopSlug);
      expect(ctx).toMatchObject({ role: account.role });
      if (account.role === 'staff') expect(ctx?.staffId).not.toBeNull();
    },
  );
});
