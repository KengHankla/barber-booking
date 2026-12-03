import { sql } from 'drizzle-orm';
import type { Database } from '@/server/db/connection';
import { memberships, staff, users } from '@/server/db/schema';

/**
 * Two shops with every kind of account the matrix needs (US-04):
 * owner, staff linked to a provider, a second linked staff, staff without a provider, and a
 * provider without any login. Inserted with the system client (passwords are not usable).
 */

export interface SeededShop {
  tenantId: string;
  slug: string;
  ownerUserId: string;
  staffUserId: string;
  staffId: string;
  otherStaffUserId: string;
  otherStaffId: string;
  unlinkedStaffUserId: string;
  noLoginStaffId: string;
}

export interface TwoTenants {
  A: SeededShop;
  B: SeededShop;
}

async function user(db: Database, email: string, name: string): Promise<string> {
  const [row] = await db
    .insert(users)
    .values({ email, name, passwordHash: 'not-a-usable-hash' })
    .returning({ id: users.id });
  return row!.id;
}

async function seedShop(db: Database, slug: string): Promise<SeededShop> {
  const [tenant] = await db.execute<{ id: string }>(
    sql`insert into tenants (slug, name, timezone) values (${slug}, ${`Shop ${slug}`}, 'Asia/Bangkok') returning id`,
  );
  const tenantId = tenant!.id;
  const ownerUserId = await user(db, `owner@${slug}.test`, `Owner ${slug}`);
  const staffUserId = await user(db, `staff@${slug}.test`, `Staff ${slug}`);
  const otherStaffUserId = await user(db, `staff2@${slug}.test`, `Staff2 ${slug}`);
  const unlinkedStaffUserId = await user(db, `unlinked@${slug}.test`, `Unlinked ${slug}`);
  await db.insert(memberships).values([
    { tenantId, userId: ownerUserId, role: 'owner' },
    { tenantId, userId: staffUserId, role: 'staff' },
    { tenantId, userId: otherStaffUserId, role: 'staff' },
    { tenantId, userId: unlinkedStaffUserId, role: 'staff' },
  ]);
  const [linked, other, noLogin] = await db
    .insert(staff)
    .values([
      { tenantId, userId: staffUserId, displayName: `Barber ${slug}` },
      { tenantId, userId: otherStaffUserId, displayName: `Barber2 ${slug}` },
      { tenantId, userId: null, displayName: `No-login ${slug}` },
    ])
    .returning({ id: staff.id });
  return {
    tenantId,
    slug,
    ownerUserId,
    staffUserId,
    staffId: linked!.id,
    otherStaffUserId,
    otherStaffId: other!.id,
    unlinkedStaffUserId,
    noLoginStaffId: noLogin!.id,
  };
}

export async function seedTwoTenants(db: Database): Promise<TwoTenants> {
  return { A: await seedShop(db, 'matrix-a'), B: await seedShop(db, 'matrix-b') };
}

/** Fingerprint of all tenant data, to prove a refused call changed nothing. */
export async function dataFingerprint(db: Database): Promise<string> {
  const tables = [
    'tenants',
    'users',
    'memberships',
    'invitations',
    'staff',
    'services',
    'staff_services',
    'working_hours',
    'staff_breaks',
    'time_off',
  ];
  const parts: string[] = [];
  for (const table of tables) {
    const [row] = await db.execute<{ h: string }>(
      sql.raw(
        `select coalesce(md5(string_agg(t::text, '|' order by t::text)), '') as h from ${table} t`,
      ),
    );
    parts.push(`${table}:${row!.h}`);
  }
  return parts.join(',');
}
