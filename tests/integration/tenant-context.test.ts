import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listUserShops, resolveTenantContext } from '@/server/auth/tenant-context';
import { memberships, users } from '@/server/db/schema';
import { connectSystem, seedTenant, truncateAll, type SeededTenant } from './helpers';

/**
 * T1.8: slug -> tenant -> membership (+ staffId) from the DB on every call. Uses the app's own
 * pools (system client + app_rw via withTenant), configured from .env like the running app.
 */
const system = connectSystem();
let A: SeededTenant;
let B: SeededTenant;
let staffUserId: string;

beforeAll(async () => {
  await truncateAll(system.db);
  A = await seedTenant(system.db, 'ctx-shop-a');
  B = await seedTenant(system.db, 'ctx-shop-b');
  const [u] = await system.db
    .insert(users)
    .values({ email: 'staff@ctx.test', name: 'Staff', passwordHash: 'x' })
    .returning({ id: users.id });
  staffUserId = u!.id;
  await system.db
    .insert(memberships)
    .values({ tenantId: A.tenantId, userId: staffUserId, role: 'staff' });
});

afterAll(async () => {
  await system.close();
});

describe('resolveTenantContext', () => {
  it('owner of A gets the context of A with role and linked staffId', async () => {
    const ctx = await resolveTenantContext(A.ownerUserId, 'ctx-shop-a');
    expect(ctx).toMatchObject({
      tenantId: A.tenantId,
      userId: A.ownerUserId,
      role: 'owner',
      staffId: A.linkedStaffId,
      userName: 'Owner ctx-shop-a',
      tenant: { id: A.tenantId, slug: 'ctx-shop-a', name: 'Shop ctx-shop-a' },
    });
  });

  it('slug lookup ignores case', async () => {
    expect((await resolveTenantContext(A.ownerUserId, 'CTX-Shop-A'))?.tenantId).toBe(A.tenantId);
  });

  it('a user of shop A opening /app/{slugB} gets null (-> 404)', async () => {
    expect(await resolveTenantContext(A.ownerUserId, 'ctx-shop-b')).toBeNull();
    expect(await resolveTenantContext(B.ownerUserId, 'ctx-shop-a')).toBeNull();
  });

  it.each(['no-such-shop', 'x', '../etc', ''])(
    'unknown or invalid slug %j -> null',
    async (slug) => {
      expect(await resolveTenantContext(A.ownerUserId, slug)).toBeNull();
    },
  );

  it('a staff member without a provider row gets staffId = null', async () => {
    expect(await resolveTenantContext(staffUserId, 'ctx-shop-a')).toMatchObject({
      role: 'staff',
      staffId: null,
    });
  });

  it('a role change applies on the next request; removal makes it 404', async () => {
    await system.db
      .update(memberships)
      .set({ role: 'owner' })
      .where(eq(memberships.userId, staffUserId));
    expect((await resolveTenantContext(staffUserId, 'ctx-shop-a'))?.role).toBe('owner');

    await system.db
      .update(memberships)
      .set({ role: 'staff' })
      .where(eq(memberships.userId, staffUserId));
    expect((await resolveTenantContext(staffUserId, 'ctx-shop-a'))?.role).toBe('staff');

    await system.db.delete(memberships).where(eq(memberships.userId, staffUserId));
    expect(await resolveTenantContext(staffUserId, 'ctx-shop-a')).toBeNull();
  });
});

describe('listUserShops', () => {
  it('lists only the shops the user belongs to, with role', async () => {
    expect(await listUserShops(A.ownerUserId)).toEqual([
      { slug: 'ctx-shop-a', name: 'Shop ctx-shop-a', role: 'owner' },
    ]);
    expect(await listUserShops('00000000-0000-4000-8000-000000000000')).toEqual([]);
  });
});
