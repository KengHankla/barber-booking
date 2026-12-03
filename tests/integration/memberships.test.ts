import { and, eq, isNull, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { isAppError, type AppError } from '@/lib/errors';
import { parseLinkToken, signLink } from '@/lib/links';
import { ManualClock } from '@/server/adapters/clock';
import { invitations, memberships, staff, users } from '@/server/db/schema';
import type { TenantContext } from '@/server/modules/_shared/context';
import {
  acceptInvitation,
  changeMemberRole,
  createInvitation,
  getInvitationForToken,
  listTeam,
  removeMember,
  revokeInvitation,
} from '@/server/modules/memberships/service';
import { signUp } from '@/server/modules/tenants/service';
import { connectSystem, truncateAll } from './helpers';

/** T1.10 (US-03) and T1.11: invitations, acceptance, role changes, last-owner rule. */
const system = connectSystem();
let clock: ManualClock;
let owner: TenantContext & { userId: string };
let otherShop: TenantContext & { userId: string };

afterAll(async () => {
  await system.close();
});

beforeEach(async () => {
  await truncateAll(system.db);
  clock = new ManualClock(new Date());
  const a = await signUp(
    {
      shopName: 'Team Shop',
      ownerName: 'Owner A',
      slug: 'team-shop',
      email: 'owner@team.test',
      password: 'owner-password-1',
      timezone: 'Asia/Bangkok',
    },
    { db: system.db },
  );
  owner = { tenantId: a.tenantId, userId: a.userId, role: 'owner', staffId: null };
  const b = await signUp(
    {
      shopName: 'Other Shop',
      ownerName: 'Owner B',
      slug: 'other-shop',
      email: 'owner@other.test',
      password: 'owner-password-2',
      timezone: 'Asia/Bangkok',
    },
    { db: system.db },
  );
  otherShop = { tenantId: b.tenantId, userId: b.userId, role: 'owner', staffId: null };
});

const deps = () => ({ db: system.db, clock });

async function appError(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.catch((e: unknown) => e);
  if (!isAppError(error)) throw new Error(`expected AppError, got ${String(error)}`);
  return error;
}

async function invite(email: string, role: 'owner' | 'staff' = 'staff') {
  return createInvitation(owner, { email, role }, { clock });
}

async function acceptAsNewUser(token: string, name = 'New Staff') {
  return acceptInvitation({ token, name, password: 'staff-password-1' }, deps());
}

const owners = async (tenantId: string) =>
  (
    await system.db
      .select({ n: sql<number>`count(*)::int` })
      .from(memberships)
      .where(and(eq(memberships.tenantId, tenantId), eq(memberships.role, 'owner')))
  )[0]!.n;

describe('createInvitation', () => {
  it('stores an invitation valid for 7 days and returns a signed link token', async () => {
    const result = await invite('Staff@Team.test');
    const [row] = await system.db
      .select()
      .from(invitations)
      .where(eq(invitations.id, result.invitationId));
    expect(row).toMatchObject({
      tenantId: owner.tenantId,
      email: 'staff@team.test',
      role: 'staff',
      invitedBy: owner.userId,
    });
    expect(row!.expiresAt.getTime() - clock.now().getTime()).toBe(7 * 24 * 3600 * 1000);
    expect(parseLinkToken(result.token)?.id).toBe(result.invitationId);
  });

  it('refuses a second open invitation for the same email', async () => {
    await invite('staff@team.test');
    const error = await appError(invite('STAFF@team.test'));
    expect(error.code).toBe('CONFLICT');
    expect(error.fields?.email).toBe('อีเมลนี้มีคำเชิญที่รอตอบรับอยู่แล้ว เพิกถอนคำเชิญเดิมก่อนเชิญใหม่');
  });

  it('refuses to invite someone who is already a member', async () => {
    const error = await appError(invite('owner@team.test'));
    expect(error.fields?.email).toBe('อีเมลนี้เป็นสมาชิกของร้านอยู่แล้ว');
  });

  it('validates email and role', async () => {
    const error = await appError(
      createInvitation(owner, { email: 'nope', role: 'admin' }, { clock }),
    );
    expect(error.code).toBe('VALIDATION');
    expect(Object.keys(error.fields ?? {}).sort()).toEqual(['email', 'role']);
  });
});

describe('getInvitationForToken', () => {
  it('describes a valid invitation (shop, email, role, whether the account exists)', async () => {
    const { token } = await invite('staff@team.test');
    expect(await getInvitationForToken(token, deps())).toMatchObject({
      status: 'valid',
      invitation: { tenantName: 'Team Shop', email: 'staff@team.test', role: 'staff' },
      accountExists: false,
    });
  });

  it('rejects a tampered or foreign-signed token', async () => {
    const { token, invitationId } = await invite('staff@team.test');
    // Flip a middle char: it always changes the decoded signature bytes.
    const at = token.length - 10;
    const tampered = token.slice(0, at) + (token[at] === 'A' ? 'B' : 'A') + token.slice(at + 1);
    expect(await getInvitationForToken(tampered, deps())).toEqual({ status: 'invalid' });
    const forged = signLink({ kind: 'invitation', id: invitationId, version: 1 }, 'x'.repeat(40));
    expect(await getInvitationForToken(forged, deps())).toEqual({ status: 'invalid' });
    expect(await getInvitationForToken('garbage', deps())).toEqual({ status: 'invalid' });
  });

  it('rejects expired, revoked and used invitations', async () => {
    const expired = await invite('a@team.test');
    const revoked = await invite('b@team.test');
    const used = await invite('c@team.test');
    await revokeInvitation(owner, { invitationId: revoked.invitationId });
    await acceptAsNewUser(used.token);
    clock.advance({ days: 7, seconds: 1 });

    for (const { token } of [expired, revoked, used]) {
      expect(await getInvitationForToken(token, deps())).toEqual({ status: 'invalid' });
    }
  });
});

describe('acceptInvitation', () => {
  it('new user: creates the account and the membership with the invited role', async () => {
    const { token } = await invite('staff@team.test');
    const result = await acceptAsNewUser(token, 'พี่นุ่น');
    expect(result).toMatchObject({ tenantSlug: 'team-shop', email: 'staff@team.test' });

    const [user] = await system.db.select().from(users).where(eq(users.id, result.userId));
    expect(user).toMatchObject({ name: 'พี่นุ่น', email: 'staff@team.test' });
    expect(user!.passwordHash).toMatch(/^\$argon2id\$/);
    const rows = await system.db
      .select()
      .from(memberships)
      .where(eq(memberships.userId, result.userId));
    expect(rows).toEqual([expect.objectContaining({ tenantId: owner.tenantId, role: 'staff' })]);
  });

  it('the same link cannot be used twice', async () => {
    const { token } = await invite('staff@team.test');
    await acceptAsNewUser(token);
    expect((await appError(acceptAsNewUser(token))).code).toBe('NOT_FOUND');
  });

  it('two concurrent accepts of one link: exactly one succeeds', async () => {
    const { token } = await invite('staff@team.test');
    const results = await Promise.allSettled([acceptAsNewUser(token), acceptAsNewUser(token)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected');
    expect(isAppError(rejected?.reason)).toBe(true);
    const rows = await system.db
      .select()
      .from(memberships)
      .where(eq(memberships.tenantId, owner.tenantId));
    expect(rows).toHaveLength(2);
  });

  it('existing account: accepts only when logged in as the invited email', async () => {
    const { token } = await invite('owner@other.test', 'owner');
    expect(await getInvitationForToken(token, deps())).toMatchObject({ accountExists: true });

    // anonymous "new user" attempt for an existing email is refused, link stays usable
    expect((await appError(acceptAsNewUser(token))).code).toBe('CONFLICT');
    // logged in as somebody else
    const wrong = await appError(acceptInvitation({ token, sessionUserId: owner.userId }, deps()));
    expect(wrong.code).toBe('FORBIDDEN');

    const ok = await acceptInvitation({ token, sessionUserId: otherShop.userId }, deps());
    expect(ok.userId).toBe(otherShop.userId);
    const rows = await system.db
      .select({ role: memberships.role })
      .from(memberships)
      .where(
        and(eq(memberships.tenantId, owner.tenantId), eq(memberships.userId, otherShop.userId)),
      );
    expect(rows).toEqual([{ role: 'owner' }]);
  });

  it('validates name and password for a new account and keeps the link usable', async () => {
    const { token } = await invite('staff@team.test');
    const error = await appError(acceptInvitation({ token, name: '', password: 'short' }, deps()));
    expect(error.code).toBe('VALIDATION');
    expect(Object.keys(error.fields ?? {}).sort()).toEqual(['name', 'password']);
    expect(await getInvitationForToken(token, deps())).toMatchObject({ status: 'valid' });
  });
});

describe('listTeam', () => {
  it('lists members (safe columns) and open invitations with their links', async () => {
    const { invitationId } = await invite('staff@team.test');
    const team = await listTeam(owner, { clock });
    expect(team.members).toEqual([
      expect.objectContaining({ userId: owner.userId, name: 'Owner A', role: 'owner' }),
    ]);
    expect(team.invitations).toEqual([
      expect.objectContaining({ id: invitationId, email: 'staff@team.test', expired: false }),
    ]);
    expect(parseLinkToken(team.invitations[0]!.token)?.id).toBe(invitationId);
  });
});

describe('member management (T1.11)', () => {
  async function addStaffMember(email: string) {
    const { token } = await invite(email);
    const { userId } = await acceptAsNewUser(token, email);
    const [m] = await system.db
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.tenantId, owner.tenantId), eq(memberships.userId, userId)));
    return { userId, membershipId: m!.id };
  }

  const ownerMembershipId = async () =>
    (
      await system.db
        .select({ id: memberships.id })
        .from(memberships)
        .where(and(eq(memberships.tenantId, owner.tenantId), eq(memberships.userId, owner.userId)))
    )[0]!.id;

  it('changes a role; the last owner cannot be demoted or removed', async () => {
    const staffMember = await addStaffMember('s@team.test');
    await changeMemberRole(owner, { membershipId: staffMember.membershipId, role: 'owner' });
    expect(await owners(owner.tenantId)).toBe(2);

    await changeMemberRole(owner, { membershipId: staffMember.membershipId, role: 'staff' });
    const self = await ownerMembershipId();
    const demote = await appError(changeMemberRole(owner, { membershipId: self, role: 'staff' }));
    expect(demote).toMatchObject({ code: 'CONFLICT', message: 'ร้านต้องมีเจ้าของร้านอย่างน้อย 1 คน' });
    expect((await appError(removeMember(owner, { membershipId: self }))).code).toBe('CONFLICT');
    expect(await owners(owner.tenantId)).toBe(1);
  });

  it('two concurrent demotions of the only two owners leave at least one owner', async () => {
    const second = await addStaffMember('o2@team.test');
    await changeMemberRole(owner, { membershipId: second.membershipId, role: 'owner' });
    const first = await ownerMembershipId();

    // Barrier: hold row locks on both owner memberships so both demotions are in flight at the
    // same time (without the tenant lock, both would count 2 owners, then wait on the UPDATE).
    // Released only once both app_rw transactions are waiting on a lock. Without this the two
    // calls tend to run one after the other and the test cannot catch a missing tenant lock.
    let demotions!: Promise<PromiseSettledResult<void>[]>;
    let bothWaiting = false;
    await system.db.transaction(async (tx) => {
      await tx.execute(
        sql`select id from memberships where tenant_id = ${owner.tenantId} and role = 'owner' for update`,
      );
      demotions = Promise.allSettled([
        changeMemberRole(owner, { membershipId: first, role: 'staff' }),
        changeMemberRole(owner, { membershipId: second.membershipId, role: 'staff' }),
      ]);
      for (let i = 0; i < 500 && !bothWaiting; i++) {
        const [row] = await system.db.execute<{ n: number }>(
          sql`select count(*)::int as n from pg_stat_activity
              where usename = 'app_rw' and wait_event_type = 'Lock'`,
        );
        bothWaiting = (row?.n ?? 0) >= 2;
        if (!bothWaiting) await new Promise((resolve) => setTimeout(resolve, 10));
      }
    });
    const results = await demotions;
    expect(bothWaiting, 'both demotions should have been blocked at the barrier').toBe(true);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await owners(owner.tenantId)).toBe(1);
  });

  it('concurrent removal of two owners also leaves one', async () => {
    const second = await addStaffMember('o3@team.test');
    await changeMemberRole(owner, { membershipId: second.membershipId, role: 'owner' });
    const first = await ownerMembershipId();
    await Promise.allSettled([
      removeMember(owner, { membershipId: first }),
      removeMember(owner, { membershipId: second.membershipId }),
    ]);
    expect(await owners(owner.tenantId)).toBe(1);
  });

  it('removing a member keeps their provider row (user_id -> NULL)', async () => {
    const member = await addStaffMember('barber@team.test');
    const [provider] = await system.db
      .insert(staff)
      .values({ tenantId: owner.tenantId, userId: member.userId, displayName: 'Barber' })
      .returning({ id: staff.id });
    await removeMember(owner, { membershipId: member.membershipId });
    const [after] = await system.db.select().from(staff).where(eq(staff.id, provider!.id));
    expect(after).toMatchObject({ userId: null, displayName: 'Barber' });
  });

  it('cannot touch memberships or invitations of another shop (404)', async () => {
    const theirs = (
      await system.db
        .select({ id: memberships.id })
        .from(memberships)
        .where(eq(memberships.tenantId, otherShop.tenantId))
    )[0]!.id;
    expect((await appError(removeMember(owner, { membershipId: theirs }))).code).toBe('NOT_FOUND');
    expect(
      (await appError(changeMemberRole(owner, { membershipId: theirs, role: 'staff' }))).code,
    ).toBe('NOT_FOUND');
    const foreign = await createInvitation(
      otherShop,
      { email: 'x@o.test', role: 'staff' },
      { clock },
    );
    expect(
      (await appError(revokeInvitation(owner, { invitationId: foreign.invitationId }))).code,
    ).toBe('NOT_FOUND');
  });

  it('revoking lets the owner invite the same email again', async () => {
    const first = await invite('again@team.test');
    await revokeInvitation(owner, { invitationId: first.invitationId });
    await invite('again@team.test');
    const open = await system.db
      .select()
      .from(invitations)
      .where(and(eq(invitations.email, 'again@team.test'), isNull(invitations.revokedAt)));
    expect(open).toHaveLength(1);
  });
});
