import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { th } from '@/i18n/th';
import { isAppError, type AppError } from '@/lib/errors';
import { memberships, staff, staffServices, users } from '@/server/db/schema';
import type { TenantContext } from '@/server/modules/_shared/context';
import {
  createService,
  createStaff,
  linkStaffUser,
  listBookableStaff,
  listStaff,
  renameStaff,
  setServiceActive,
  setStaffActive,
  setStaffServices,
} from '@/server/modules/catalog/service';
import { removeMember } from '@/server/modules/memberships/service';
import { connectSystem, seedTenant, truncateAll, type SeededTenant } from './helpers';

/**
 * T2.3 (US-06): providers without a login, link/unlink to members, services they can do.
 * The membership rules ("member of this shop", "one provider per user") are decided by the
 * database (composite FK + partial unique), not by a check-then-act in the service.
 */
const system = connectSystem();
let A: SeededTenant;
let B: SeededTenant;
let ownerA: TenantContext;
let ownerB: TenantContext;

afterAll(async () => {
  await system.close();
});

beforeEach(async () => {
  await truncateAll(system.db);
  A = await seedTenant(system.db, 'staff-a');
  B = await seedTenant(system.db, 'staff-b');
  ownerA = { tenantId: A.tenantId, userId: A.ownerUserId, role: 'owner', staffId: null };
  ownerB = { tenantId: B.tenantId, userId: B.ownerUserId, role: 'owner', staffId: null };
});

async function appError(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  if (!isAppError(error)) throw new Error(`expected an AppError, got ${String(error)}`);
  return error;
}

/** A staff member of shop A (membership, no provider row yet). */
async function addMember(tenantId: string, email: string) {
  const [user] = await system.db
    .insert(users)
    .values({ email, name: `Member ${email}`, passwordHash: 'not-a-real-hash' })
    .returning({ id: users.id });
  const [membership] = await system.db
    .insert(memberships)
    .values({ tenantId, userId: user!.id, role: 'staff' })
    .returning({ id: memberships.id });
  return { userId: user!.id, membershipId: membership!.id };
}

const staffRow = async (id: string) =>
  (await system.db.select().from(staff).where(eq(staff.id, id)))[0];
const linksOf = async (staffId: string) =>
  (
    await system.db
      .select({ serviceId: staffServices.serviceId })
      .from(staffServices)
      .where(eq(staffServices.staffId, staffId))
  )
    .map((r) => r.serviceId)
    .sort();

const svc = (ctx: TenantContext, name: string) =>
  createService(ctx, { name, durationMinutes: 30, price: '100' });

describe('createStaff', () => {
  it('adds a provider with only a display name: no account, active, with its services', async () => {
    const { id: cut } = await svc(ownerA, 'ตัดผม');
    const { id } = await createStaff(ownerA, { displayName: ' พี่ต้น ', serviceIds: [cut] });
    expect(await staffRow(id)).toMatchObject({
      tenantId: A.tenantId,
      userId: null,
      displayName: 'พี่ต้น',
      active: true,
    });
    expect(await linksOf(id)).toEqual([cut]);
  });

  it('a service of another shop is refused (composite FK) and no provider is left behind', async () => {
    const { id: theirs } = await svc(ownerB, 'B');
    const before = (await listStaff(ownerA)).staff.length;
    const error = await appError(createStaff(ownerA, { displayName: 'X', serviceIds: [theirs] }));
    expect(error.code).toBe('VALIDATION');
    expect(error.fields?.serviceIds).toBe(th.staff.errors.serviceNotFound);
    expect((await listStaff(ownerA)).staff.length).toBe(before);
  });

  it('rejects an empty name with a Thai message', async () => {
    const error = await appError(createStaff(ownerA, { displayName: '  ' }));
    expect(error.fields).toEqual({ displayName: th.staff.errors.nameRequired });
  });
});

describe('renameStaff / setStaffActive', () => {
  it('renames and closes a provider without deleting it', async () => {
    await renameStaff(ownerA, { staffId: A.unlinkedStaffId, displayName: 'ช่างใหม่' });
    await setStaffActive(ownerA, { staffId: A.unlinkedStaffId, active: false });
    expect(await staffRow(A.unlinkedStaffId)).toMatchObject({
      displayName: 'ช่างใหม่',
      active: false,
    });
  });

  it("another shop's provider is NOT_FOUND and unchanged", async () => {
    expect(
      (await appError(renameStaff(ownerA, { staffId: B.unlinkedStaffId, displayName: 'x' }))).code,
    ).toBe('NOT_FOUND');
    expect(
      (await appError(setStaffActive(ownerA, { staffId: B.unlinkedStaffId, active: false }))).code,
    ).toBe('NOT_FOUND');
    expect(await staffRow(B.unlinkedStaffId)).toMatchObject({ active: true });
  });
});

describe('setStaffServices + public query (US-06 AC1/AC2)', () => {
  it('replaces the set; the public query offers only active providers linked to the service', async () => {
    const { id: cut } = await svc(ownerA, 'ตัดผม');
    const { id: color } = await svc(ownerA, 'ทำสี');
    await setStaffServices(ownerA, { staffId: A.unlinkedStaffId, serviceIds: [cut, color] });
    await setStaffServices(ownerA, { staffId: A.linkedStaffId, serviceIds: [cut] });
    await setStaffServices(ownerA, { staffId: A.unlinkedStaffId, serviceIds: [color] });
    expect(await linksOf(A.unlinkedStaffId)).toEqual([color]);

    // No-login provider is bookable like any other.
    expect((await listBookableStaff(A.tenantId, color)).map((s) => s.id)).toEqual([
      A.unlinkedStaffId,
    ]);
    expect((await listBookableStaff(A.tenantId, cut)).map((s) => s.id)).toEqual([A.linkedStaffId]);

    await setStaffActive(ownerA, { staffId: A.unlinkedStaffId, active: false });
    expect(await listBookableStaff(A.tenantId, color)).toEqual([]);
  });

  it('a closed service offers nobody', async () => {
    const { id: cut } = await svc(ownerA, 'ตัดผม');
    await setStaffServices(ownerA, { staffId: A.unlinkedStaffId, serviceIds: [cut] });
    await setServiceActive(ownerA, { serviceId: cut, active: false });
    expect(await listBookableStaff(A.tenantId, cut)).toEqual([]);
  });

  it('a service of another shop is refused and the old set is kept', async () => {
    const { id: cut } = await svc(ownerA, 'ตัดผม');
    const { id: theirs } = await svc(ownerB, 'B');
    await setStaffServices(ownerA, { staffId: A.unlinkedStaffId, serviceIds: [cut] });
    const error = await appError(
      setStaffServices(ownerA, { staffId: A.unlinkedStaffId, serviceIds: [theirs] }),
    );
    expect(error.fields?.serviceIds).toBe(th.staff.errors.serviceNotFound);
    expect(await linksOf(A.unlinkedStaffId)).toEqual([cut]);
  });

  it("another shop's provider is NOT_FOUND", async () => {
    expect(
      (await appError(setStaffServices(ownerA, { staffId: B.unlinkedStaffId, serviceIds: [] })))
        .code,
    ).toBe('NOT_FOUND');
  });
});

describe('linkStaffUser', () => {
  it('links a member of the shop, then unlinks; the provider stays', async () => {
    const member = await addMember(A.tenantId, 'barber@a.test');
    await linkStaffUser(ownerA, { staffId: A.unlinkedStaffId, userId: member.userId });
    expect((await staffRow(A.unlinkedStaffId))!.userId).toBe(member.userId);

    await linkStaffUser(ownerA, { staffId: A.unlinkedStaffId, userId: null });
    expect(await staffRow(A.unlinkedStaffId)).toMatchObject({ userId: null, active: true });
  });

  it('refuses a user who is not a member of this shop (FK), even a member of another shop', async () => {
    const outsider = await addMember(B.tenantId, 'other@b.test');
    for (const userId of [outsider.userId, B.ownerUserId, '00000000-0000-4000-8000-000000000000']) {
      const error = await appError(linkStaffUser(ownerA, { staffId: A.unlinkedStaffId, userId }));
      expect(error.code).toBe('VALIDATION');
      expect(error.fields?.userId).toBe(th.staff.errors.userNotMember);
    }
    expect((await staffRow(A.unlinkedStaffId))!.userId).toBeNull();
  });

  it('refuses linking one user to a second provider in the same shop (unique)', async () => {
    // seedTenant links the owner to linkedStaffId already.
    const error = await appError(
      linkStaffUser(ownerA, { staffId: A.unlinkedStaffId, userId: A.ownerUserId }),
    );
    expect(error.code).toBe('CONFLICT');
    expect(error.fields?.userId).toBe(th.staff.errors.userAlreadyLinked);
    expect((await staffRow(A.unlinkedStaffId))!.userId).toBeNull();
  });

  it("another shop's provider is NOT_FOUND", async () => {
    const member = await addMember(A.tenantId, 'x@a.test');
    expect(
      (await appError(linkStaffUser(ownerA, { staffId: B.unlinkedStaffId, userId: member.userId })))
        .code,
    ).toBe('NOT_FOUND');
  });

  it('removing the membership sets user_id to NULL and keeps the provider (ON DELETE SET NULL)', async () => {
    const member = await addMember(A.tenantId, 'leaver@a.test');
    const { id: cut } = await svc(ownerA, 'ตัดผม');
    await linkStaffUser(ownerA, { staffId: A.unlinkedStaffId, userId: member.userId });
    await setStaffServices(ownerA, { staffId: A.unlinkedStaffId, serviceIds: [cut] });

    await removeMember(ownerA, { membershipId: member.membershipId });

    expect(await staffRow(A.unlinkedStaffId)).toMatchObject({ userId: null, active: true });
    expect(await linksOf(A.unlinkedStaffId)).toEqual([cut]);
    // TODO(T3.1): also assert the provider's appointments survive once the table exists.
  });
});

describe('listStaff', () => {
  it('shows providers with account info and offers only members not linked yet', async () => {
    const free = await addMember(A.tenantId, 'free@a.test');
    const { id: cut } = await svc(ownerA, 'ตัดผม');
    await setStaffServices(ownerA, { staffId: A.linkedStaffId, serviceIds: [cut] });
    await addMember(B.tenantId, 'b-member@b.test');

    const overview = await listStaff(ownerA);
    expect(overview.services.map((s) => s.id)).toEqual([cut]);
    const byId = new Map(overview.staff.map((s) => [s.id, s]));
    expect(byId.get(A.linkedStaffId)).toMatchObject({
      userId: A.ownerUserId,
      userName: 'Owner staff-a',
      serviceIds: [cut],
    });
    expect(byId.get(A.unlinkedStaffId)).toMatchObject({ userId: null, userName: null });
    // The owner is already linked; the other shop's member never appears.
    expect(overview.linkableMembers.map((m) => m.userId)).toEqual([free.userId]);
  });
});
