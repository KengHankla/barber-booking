import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isPgError, PG_ERROR } from '@/server/db/errors';
import {
  invitations,
  memberships,
  safeUserColumns,
  staff,
  appointments,
  appointmentStatusEvents,
  tenants,
  users,
} from '@/server/db/schema';
import { runWithTenant } from '@/server/db/tenant';
import { connectApp, connectSystem, seedTenant, truncateAll, type SeededTenant } from './helpers';

/**
 * T1.4 acceptance (docs/tasks.md): (a) guard, (b) cross-tenant select/update/delete,
 * (c) no context = 0 rows, (d) password_hash unreadable, (e) wrong tenant_id insert rejected.
 * All tenant-side queries run as app_rw; the system connection is used only to seed and verify.
 */
const app = connectApp();
const system = connectSystem();
let A: SeededTenant;
let B: SeededTenant;

beforeAll(async () => {
  await truncateAll(system.db);
  A = await seedTenant(system.db, 'shop-a');
  B = await seedTenant(system.db, 'shop-b');
});

afterAll(async () => {
  await Promise.all([app.close(), system.close()]);
});

const asA = <T>(fn: Parameters<typeof runWithTenant<T>>[2]) =>
  runWithTenant(app.db, { tenantId: A.tenantId }, fn);

const TENANT_TABLES = [
  'memberships',
  'invitations',
  'staff',
  'services',
  'staff_services',
  'working_hours',
  'staff_breaks',
  'time_off',
  'appointments',
  'appointment_status_events',
];

describe('(a) guard: every table with tenant_id has RLS and a policy', () => {
  it('finds no unprotected tenant table', async () => {
    const rows = await system.db.execute<{
      table_name: string;
      rls: boolean;
      policies: number;
    }>(sql`
      select c.relname as table_name,
             c.relrowsecurity as rls,
             (select count(*)::int from pg_policies p
               where p.schemaname = 'public' and p.tablename = c.relname) as policies
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
       where c.relkind in ('r', 'p')
         and exists (select 1 from pg_attribute a
                      where a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped)
       order by 1`);

    expect(rows.map((r) => r.table_name)).toEqual(expect.arrayContaining(TENANT_TABLES));
    const unprotected = rows.filter((r) => !r.rls || r.policies === 0).map((r) => r.table_name);
    expect(unprotected).toEqual([]);
  });

  it('tenants and users also have RLS enabled', async () => {
    const rows = await system.db.execute<{ relname: string; relrowsecurity: boolean }>(sql`
      select relname, relrowsecurity from pg_class
       where relname in ('tenants', 'users') and relnamespace = 'public'::regnamespace
       order by relname`);
    expect(rows).toEqual([
      { relname: 'tenants', relrowsecurity: true },
      { relname: 'users', relrowsecurity: true },
    ]);
  });
});

describe('(b) context A cannot read, update or delete tenant B data', () => {
  it('select returns only A rows on every table', async () => {
    const seen = await asA(async (tx) => ({
      tenants: await tx.select({ id: tenants.id }).from(tenants),
      memberships: await tx.select({ t: memberships.tenantId }).from(memberships),
      invitations: await tx.select({ t: invitations.tenantId }).from(invitations),
      staff: await tx.select({ t: staff.tenantId }).from(staff),
      users: await tx.select(safeUserColumns).from(users),
    }));

    expect(seen.tenants).toEqual([{ id: A.tenantId }]);
    expect(seen.memberships).toEqual([{ t: A.tenantId }]);
    expect(seen.invitations).toEqual([{ t: A.tenantId }]);
    expect(seen.staff).toHaveLength(2);
    expect(seen.staff.every((r) => r.t === A.tenantId)).toBe(true);
    expect(seen.users.map((u) => u.id)).toEqual([A.ownerUserId]);
  });

  it('select by a B id returns nothing', async () => {
    const rows = await asA((tx) => tx.select().from(staff).where(eq(staff.id, B.linkedStaffId)));
    expect(rows).toEqual([]);
  });

  it('update and delete targeting B rows affect 0 rows and B is unchanged', async () => {
    const result = await asA(async (tx) => ({
      tenant: await tx
        .update(tenants)
        .set({ name: 'hacked' })
        .where(eq(tenants.id, B.tenantId))
        .returning({ id: tenants.id }),
      staff: await tx
        .update(staff)
        .set({ displayName: 'hacked' })
        .where(eq(staff.id, B.linkedStaffId))
        .returning({ id: staff.id }),
      invitation: await tx
        .delete(invitations)
        .where(eq(invitations.id, B.invitationId))
        .returning({ id: invitations.id }),
      membership: await tx
        .delete(memberships)
        .where(eq(memberships.id, B.membershipId))
        .returning({ id: memberships.id }),
      unlinkedStaff: await tx
        .delete(staff)
        .where(eq(staff.id, B.unlinkedStaffId))
        .returning({ id: staff.id }),
    }));
    expect(result).toEqual({
      tenant: [],
      staff: [],
      invitation: [],
      membership: [],
      unlinkedStaff: [],
    });

    const [bTenant] = await system.db.select().from(tenants).where(eq(tenants.id, B.tenantId));
    expect(bTenant?.name).toBe('Shop shop-b');
    const bStaff = await system.db.select().from(staff).where(eq(staff.tenantId, B.tenantId));
    expect(bStaff).toHaveLength(2);
    expect(bStaff.every((s) => s.displayName !== 'hacked')).toBe(true);
    const bInv = await system.db
      .select()
      .from(invitations)
      .where(eq(invitations.id, B.invitationId));
    expect(bInv).toHaveLength(1);
    const bMem = await system.db
      .select()
      .from(memberships)
      .where(eq(memberships.id, B.membershipId));
    expect(bMem).toHaveLength(1);
  });

  it('cannot move an A row into tenant B (WITH CHECK)', async () => {
    const error = await asA((tx) =>
      tx.update(staff).set({ tenantId: B.tenantId }).where(eq(staff.id, A.unlinkedStaffId)),
    ).catch((e: unknown) => e);
    expect(isPgError(error, PG_ERROR.INSUFFICIENT_PRIVILEGE)).toBe(true);
  });
});

describe('(c) no tenant context sees 0 rows (fail closed)', () => {
  it('direct app_rw queries outside withTenant return nothing', async () => {
    for (const table of [
      tenants,
      memberships,
      invitations,
      staff,
      appointments,
      appointmentStatusEvents,
    ]) {
      const rows = await app.db.select({ n: sql<number>`count(*)::int` }).from(table);
      expect(rows).toEqual([{ n: 0 }]);
    }
    const userRows = await app.db.select(safeUserColumns).from(users);
    expect(userRows).toEqual([]);
  });

  it('the setting is transaction-local and does not leak to the next query on the same connection', async () => {
    const single = connectApp(1);
    try {
      await runWithTenant(single.db, { tenantId: A.tenantId }, (tx) =>
        tx.select({ id: staff.id }).from(staff),
      );
      const after = await single.db.select({ id: staff.id }).from(staff);
      expect(after).toEqual([]);
    } finally {
      await single.close();
    }
  });

  it('a throwing callback rolls back and does not leak the context', async () => {
    const single = connectApp(1);
    try {
      const boom = new Error('boom');
      const error = await runWithTenant(single.db, { tenantId: A.tenantId }, async (tx) => {
        await tx.insert(staff).values({ tenantId: A.tenantId, displayName: 'rolled back' });
        throw boom;
      }).catch((e: unknown) => e);
      expect(error).toBe(boom);

      const persisted = await system.db
        .select()
        .from(staff)
        .where(eq(staff.displayName, 'rolled back'));
      expect(persisted).toEqual([]);
      expect(await single.db.select({ id: staff.id }).from(staff)).toEqual([]);
    } finally {
      await single.close();
    }
  });
});

describe('(d) app_rw cannot read users.password_hash', () => {
  it('selecting password_hash fails with insufficient_privilege even inside withTenant', async () => {
    const error = await asA((tx) => tx.execute(sql`select password_hash from users`)).catch(
      (e: unknown) => e,
    );
    expect(isPgError(error, PG_ERROR.INSUFFICIENT_PRIVILEGE)).toBe(true);
  });

  it('select() of all columns also fails, so code must use safeUserColumns', async () => {
    const error = await asA((tx) => tx.select().from(users)).catch((e: unknown) => e);
    expect(isPgError(error, PG_ERROR.INSUFFICIENT_PRIVILEGE)).toBe(true);
  });
});

describe('(e) inserting a row whose tenant_id differs from the context is rejected', () => {
  it.each([
    [
      'staff',
      () => asA((tx) => tx.insert(staff).values({ tenantId: B.tenantId, displayName: 'x' })),
    ],
    [
      'invitations',
      () =>
        asA((tx) =>
          tx.insert(invitations).values({
            tenantId: B.tenantId,
            email: 'x@x.test',
            role: 'staff',
            invitedBy: A.ownerUserId,
            expiresAt: new Date(Date.now() + 60_000),
          }),
        ),
    ],
    [
      'memberships',
      () =>
        asA((tx) =>
          tx
            .insert(memberships)
            .values({ tenantId: B.tenantId, userId: A.ownerUserId, role: 'owner' }),
        ),
    ],
  ])('%s', async (_name, attempt) => {
    const error = await attempt().catch((e: unknown) => e);
    expect(isPgError(error, PG_ERROR.INSUFFICIENT_PRIVILEGE)).toBe(true);
  });

  it('insert with the matching tenant_id succeeds', async () => {
    const [row] = await asA((tx) =>
      tx
        .insert(staff)
        .values({ tenantId: A.tenantId, displayName: 'new barber' })
        .returning({ id: staff.id }),
    );
    expect(row?.id).toBeTypeOf('string');
  });
});

describe('composite FK staff -> memberships (database-level, independent of RLS)', () => {
  it('rejects linking a provider to a user who is a member of another tenant only', async () => {
    const error = await system.db
      .insert(staff)
      .values({ tenantId: A.tenantId, userId: B.ownerUserId, displayName: 'cross' })
      .catch((e: unknown) => e);
    expect(isPgError(error, PG_ERROR.FOREIGN_KEY_VIOLATION)).toBe(true);
  });

  it('removing the membership keeps the provider and only nulls user_id', async () => {
    const [m] = await system.db
      .insert(users)
      .values({ email: 'leaver@shop-a.test', name: 'Leaver', passwordHash: 'x' })
      .returning({ id: users.id });
    await system.db
      .insert(memberships)
      .values({ tenantId: A.tenantId, userId: m!.id, role: 'staff' });
    const [s] = await system.db
      .insert(staff)
      .values({ tenantId: A.tenantId, userId: m!.id, displayName: 'Leaver' })
      .returning({ id: staff.id });

    await asA((tx) => tx.delete(memberships).where(eq(memberships.userId, m!.id)));

    const [after] = await system.db.select().from(staff).where(eq(staff.id, s!.id));
    expect(after).toMatchObject({ tenantId: A.tenantId, userId: null, displayName: 'Leaver' });
  });
});
