import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { requireTenantPermission } from '@/server/auth/tenant-context';
import { runAs } from '../helpers/as-user';
import { seedTwoTenants, type TwoTenants } from '../helpers/two-tenants';
import { connectSystem, truncateAll } from './helpers';

/**
 * Owner-only pages answer a real HTTP 403 via Next's forbidden() (authInterrupts), checked
 * before anything renders. forbidden()/notFound() throw errors whose digest carries the status.
 */
vi.mock('@/server/auth/session', async () => (await import('../helpers/as-user')).sessionMock);
// next.config.ts sets experimental.authInterrupts; Next exposes it to forbidden() via this env.
vi.stubEnv('__NEXT_EXPERIMENTAL_AUTH_INTERRUPTS', 'true');

const system = connectSystem();
let world: TwoTenants;

beforeAll(async () => {
  await truncateAll(system.db);
  world = await seedTwoTenants(system.db);
});

afterAll(async () => {
  await system.close();
});

const digestOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'resolved',
    (e: unknown) => (e as { digest?: string }).digest ?? String(e),
  );

describe('requireTenantPermission', () => {
  it('owner gets the context', async () => {
    const ctx = await runAs(world.A.ownerUserId, () =>
      requireTenantPermission(world.A.slug, 'members.manage'),
    );
    expect(ctx).toMatchObject({ tenantId: world.A.tenantId, role: 'owner' });
  });

  it('staff of the shop -> forbidden() (HTTP 403)', async () => {
    for (const userId of [world.A.staffUserId, world.A.unlinkedStaffUserId]) {
      expect(
        await digestOf(
          runAs(userId, () => requireTenantPermission(world.A.slug, 'members.manage')),
        ),
      ).toBe('NEXT_HTTP_ERROR_FALLBACK;403');
    }
  });

  it('member of another shop -> notFound() (HTTP 404), not 403', async () => {
    expect(
      await digestOf(
        runAs(world.B.ownerUserId, () => requireTenantPermission(world.A.slug, 'members.manage')),
      ),
    ).toBe('NEXT_HTTP_ERROR_FALLBACK;404');
  });
});
