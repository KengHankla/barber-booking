import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { can, type Action } from '@/server/auth/policy';
import { actionRegistry } from '@/server/auth/tenant-action';
import { runAs } from '../../helpers/as-user';
import {
  absolute,
  findRouteHandlers,
  findServerActionModules,
  findTenantPages,
} from '../../helpers/endpoints';
import {
  checkAppointmentListScoped,
  checkAppointmentScoped,
  checkStaffScopedInput,
  missingFixtures,
  type ScopedFixture,
  type ScopedWorld,
} from '../../helpers/matrix';
import { dataFingerprint, seedTwoTenants, type TwoTenants } from '../../helpers/two-tenants';
import { connectSystem, truncateAll } from '../helpers';

/**
 * T1.12 / US-04: endpoint x role matrix over EVERY registered tenantAction, plus a coverage
 * check that fails when a Server Action, Route Handler or dashboard page is not covered.
 */

vi.mock('@/server/auth/session', async () => (await import('../../helpers/as-user')).sessionMock);

/** Server Actions reachable without a tenant context. Each must justify itself. */
const PUBLIC_SERVER_ACTIONS: Record<string, { exports: string[]; why: string }> = {
  'src/app/(auth)/signup/actions.ts': {
    exports: ['signupAction', 'checkSlugAction'],
    why: 'US-01 signup: creates a new tenant, no tenant context exists yet',
  },
  'src/app/(auth)/invite/[token]/actions.ts': {
    exports: ['acceptInvitationAction'],
    why: 'US-03: the signed invitation link is the credential (checked in the service)',
  },
};

/** Route Handlers outside the tenantAction registry. */
const PUBLIC_ROUTES: Record<string, string> = {
  'src/app/api/auth/[...nextauth]/route.ts': 'Auth.js login/logout/session (US-02)',
  'src/app/api/public/[slug]/availability/route.ts':
    'Public availability (tenant-scoped service and staff lookup)',
  'src/app/api/public/[slug]/appointments/route.ts':
    'Public booking (cross-tenant service and staff covered in booking.test.ts)',
};

/**
 * Who may open each page under /app/[tenantSlug]: 'member' = any member of the shop (404 for
 * others), or the permission the page needs (403 via forbidden() for members without it).
 */
const PAGE_ACCESS: Record<string, 'member' | Action> = {
  'src/app/app/[tenantSlug]/page.tsx': 'member',
  'src/app/app/[tenantSlug]/members/page.tsx': 'members.manage',
  'src/app/app/[tenantSlug]/settings/page.tsx': 'settings.manage',
  'src/app/app/[tenantSlug]/services/page.tsx': 'catalog.manage',
  'src/app/app/[tenantSlug]/staff/page.tsx': 'catalog.manage',
  'src/app/app/[tenantSlug]/hours/page.tsx': 'schedule.manage',
  'src/app/app/[tenantSlug]/staff/[staffId]/schedule/page.tsx': 'schedule.manage',
  'src/app/app/[tenantSlug]/time-off/page.tsx': 'schedule.manage',
};

/**
 * Inputs for actions flagged appointmentScoped / appointmentListScoped / staffScopedInput.
 * Appointment endpoints arrive in T4.6-T4.8; a flagged action without an entry fails the test.
 */
const MATRIX_FIXTURES: Record<string, ScopedFixture> = {};

// Load every Server Action module so the registry is complete before the matrix is built.
const actionModules = findServerActionModules();
const loadedExports = new Map<string, Record<string, unknown>>();
for (const path of actionModules) {
  loadedExports.set(
    path,
    (await import(pathToFileURL(absolute(path)).href)) as Record<string, unknown>,
  );
}
const registered = actionRegistry.list();

const system = connectSystem();
let world: TwoTenants;

beforeAll(async () => {
  await truncateAll(system.db);
  world = await seedTwoTenants(system.db);
});

afterAll(async () => {
  await system.close();
});

describe('coverage: every entry point is in the matrix', () => {
  it('finds the known action modules and registered actions', () => {
    expect(actionModules.length).toBeGreaterThan(0);
    expect(registered.map((a) => a.name)).toEqual(
      expect.arrayContaining([
        'members.invite',
        'members.changeRole',
        'members.remove',
        'members.revokeInvitation',
        'settings.update',
        'services.create',
        'services.update',
        'services.setActive',
        'staff.create',
        'staff.rename',
        'staff.setActive',
        'staff.setServices',
        'staff.linkUser',
        'schedule.save',
        'schedule.copy',
        'timeOff.create',
        'timeOff.delete',
      ]),
    );
  });

  it('each Server Action export is a registered tenantAction or a listed public action', () => {
    const invokes = new Set<unknown>(registered.map((a) => a.invoke));
    const uncovered: string[] = [];
    for (const [path, exports] of loadedExports) {
      const allowed = PUBLIC_SERVER_ACTIONS[path]?.exports ?? [];
      for (const [name, value] of Object.entries(exports)) {
        if (typeof value !== 'function') continue;
        if (!invokes.has(value) && !allowed.includes(name)) uncovered.push(`${path}#${name}`);
      }
    }
    expect(uncovered, 'wrap these in tenantAction() or list them as public').toEqual([]);
  });

  it('the public allowlists have no stale entries', () => {
    for (const [path, { exports }] of Object.entries(PUBLIC_SERVER_ACTIONS)) {
      const loaded = loadedExports.get(path);
      expect(loaded, `${path} is listed but not found`).toBeDefined();
      for (const name of exports) expect(typeof loaded![name], `${path}#${name}`).toBe('function');
    }
    const routes = findRouteHandlers();
    for (const path of Object.keys(PUBLIC_ROUTES)) expect(routes).toContain(path);
  });

  it('each Route Handler is listed (new routes need a matrix entry)', () => {
    const unknown = findRouteHandlers().filter((path) => !(path in PUBLIC_ROUTES));
    expect(unknown, 'add these routes to the matrix').toEqual([]);
  });

  it('each dashboard page is listed with its access rule and checks it before rendering', () => {
    const pages = findTenantPages();
    expect(pages.length).toBeGreaterThan(0);
    const problems: string[] = [];
    for (const page of pages) {
      const rule = PAGE_ACCESS[page.path];
      if (!rule) {
        problems.push(`${page.path}: add it to PAGE_ACCESS`);
      } else if (rule === 'member') {
        if (!page.source.includes('requireTenantContext(')) {
          problems.push(`${page.path}: must call requireTenantContext(`);
        }
      } else if (!new RegExp(`requireTenantPermission\([^)]*'${rule}'\)`).test(page.source)) {
        problems.push(`${page.path}: must call requireTenantPermission(slug, '${rule}')`);
      }
      // A permission page must answer HTTP 403, not render a "forbidden" component with 200.
      if (page.source.includes('<Forbidden'))
        problems.push(`${page.path}: use forbidden(), not <Forbidden>`);
    }
    for (const path of Object.keys(PAGE_ACCESS)) {
      if (!pages.some((p) => p.path === path)) problems.push(`${path}: listed but not found`);
    }
    expect(problems).toEqual([]);
  });

  it('flagged actions have the fixtures their scoped checks need', () => {
    expect(missingFixtures(registered, MATRIX_FIXTURES)).toEqual([]);
  });
});

describe.each(registered.map((a) => [a.name, a] as const))('%s', (_name, action) => {
  const A = () => world.A;
  const call = (userId: string | null, slug: string) =>
    runAs(userId, () => action.invoke(slug, {}));

  async function expectRefusedWithoutChange(userId: string | null, slug: string, status: number) {
    const before = await dataFingerprint(system.db);
    const result = await call(userId, slug);
    expect(result).toMatchObject({ ok: false, status });
    expect(await dataFingerprint(system.db)).toBe(before);
  }

  it('not logged in -> 401', async () => {
    await expectRefusedWithoutChange(null, A().slug, 401);
  });

  it('member of another shop -> 404 (not 403)', async () => {
    await expectRefusedWithoutChange(world.B.ownerUserId, A().slug, 404);
    await expectRefusedWithoutChange(world.B.staffUserId, A().slug, 404);
  });

  it('unknown shop -> 404', async () => {
    await expectRefusedWithoutChange(A().ownerUserId, 'no-such-shop', 404);
  });

  it('role without the permission -> 403, nothing changes', async () => {
    const staffCases = [
      { userId: A().staffUserId, staffId: A().staffId },
      { userId: A().unlinkedStaffUserId, staffId: null },
    ];
    for (const s of staffCases) {
      const allowed = can(
        { tenantId: A().tenantId, role: 'staff', staffId: s.staffId },
        action.permission,
      );
      if (!allowed) await expectRefusedWithoutChange(s.userId, A().slug, 403);
    }
  });

  it('owner passes the guard (reaches input validation)', async () => {
    const result = await call(A().ownerUserId, A().slug);
    if (!result.ok) expect([401, 403, 404]).not.toContain(result.status);
  });

  it('scoped checks (appointment / list / staffId input)', async () => {
    const scoped: ScopedWorld = {
      tenantSlug: A().slug,
      staffA: { staffId: A().staffId },
      otherStaffIds: [A().otherStaffId, A().noLoginStaffId],
      // Appointments of other providers are seeded once the appointments table exists (M3).
      foreignAppointmentIds: [],
      runAsStaffA: (fn) => runAs(A().staffUserId, fn),
    };
    const fixture = MATRIX_FIXTURES[action.name] ?? {};
    const violations = [
      ...(action.appointmentScoped ? await checkAppointmentScoped(action, fixture, scoped) : []),
      ...(action.appointmentListScoped
        ? await checkAppointmentListScoped(action, fixture, scoped)
        : []),
      ...(action.staffScopedInput ? await checkStaffScopedInput(action, fixture, scoped) : []),
    ];
    expect(violations).toEqual([]);
  });
});
