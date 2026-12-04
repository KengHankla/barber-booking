import { sql } from 'drizzle-orm';
import { parseDbEnv } from '@/lib/env';
import { createDatabase, type Database, type DatabaseHandle } from '@/server/db/connection';
import { invitations, memberships, staff, tenants, users } from '@/server/db/schema';

export const dbEnv = () => parseDbEnv(process.env);

/** Connection as role app_rw (RLS applies). */
export const connectApp = (max = 2): DatabaseHandle =>
  createDatabase(dbEnv().DATABASE_URL, { max });
/** Connection as table owner (bypasses RLS). For seeding and verifying only. */
export const connectSystem = (): DatabaseHandle =>
  createDatabase(dbEnv().DATABASE_SYSTEM_URL, { max: 2 });

export async function truncateAll(db: Database): Promise<void> {
  await db.execute(
    sql`TRUNCATE appointment_status_events, appointments, time_off, staff_breaks, working_hours, staff_services, services, staff, invitations, memberships, users, tenants, rate_limits RESTART IDENTITY CASCADE`,
  );
}

export interface SeededTenant {
  tenantId: string;
  ownerUserId: string;
  membershipId: string;
  invitationId: string;
  linkedStaffId: string;
  unlinkedStaffId: string;
}

/** One tenant with an owner, an open invitation, a provider with login and one without. */
export async function seedTenant(db: Database, slug: string): Promise<SeededTenant> {
  const [tenant] = await db
    .insert(tenants)
    .values({ slug, name: `Shop ${slug}`, timezone: 'Asia/Bangkok' })
    .returning({ id: tenants.id });
  const [user] = await db
    .insert(users)
    .values({ email: `owner@${slug}.test`, name: `Owner ${slug}`, passwordHash: 'not-a-real-hash' })
    .returning({ id: users.id });
  const tenantId = tenant!.id;
  const ownerUserId = user!.id;
  const [membership] = await db
    .insert(memberships)
    .values({ tenantId, userId: ownerUserId, role: 'owner' })
    .returning({ id: memberships.id });
  const [invitation] = await db
    .insert(invitations)
    .values({
      tenantId,
      email: `staff@${slug}.test`,
      role: 'staff',
      invitedBy: ownerUserId,
      expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
    })
    .returning({ id: invitations.id });
  const [linked, unlinked] = await db
    .insert(staff)
    .values([
      { tenantId, userId: ownerUserId, displayName: `Owner-barber ${slug}` },
      { tenantId, userId: null, displayName: `No-login barber ${slug}` },
    ])
    .returning({ id: staff.id });
  return {
    tenantId,
    ownerUserId,
    membershipId: membership!.id,
    invitationId: invitation!.id,
    linkedStaffId: linked!.id,
    unlinkedStaffId: unlinked!.id,
  };
}
