import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { th } from '@/i18n/th';
import { AppError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { isPgError, PG_ERROR } from '@/server/db/errors';
import {
  memberships,
  services,
  staff,
  staffServices,
  users,
  type MemberRole,
} from '@/server/db/schema';
import { withTenant, type TenantTx } from '@/server/db/tenant';
import type { TenantContext } from '@/server/modules/_shared/context';
import { parseInput } from '@/server/modules/_shared/parse';
import {
  createStaffSchema,
  linkStaffUserSchema,
  renameStaffSchema,
  setStaffActiveSchema,
  setStaffServicesSchema,
} from './schema';

/**
 * Providers and what they can do (US-06, T2.3). A provider may have no login (`user_id` NULL,
 * decisions.md round 2). Linking to a member relies on the database: the composite FK
 * (tenant_id, user_id) -> memberships refuses non-members, the partial unique
 * (tenant_id, user_id) refuses a second provider for the same account (no check-then-act race).
 */

const t = th.staff.errors;

export interface StaffRow {
  id: string;
  displayName: string;
  active: boolean;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  serviceIds: string[];
}

export interface LinkableMember {
  userId: string;
  name: string;
  email: string;
  role: MemberRole;
}

export interface StaffOverview {
  staff: StaffRow[];
  /** Every service of the shop (open and closed) for the "can do" checkboxes. */
  services: { id: string; name: string; active: boolean }[];
  /** Members not linked to any provider yet (the link dropdown, tasks.md T2.3). */
  linkableMembers: LinkableMember[];
}

export async function listStaff(ctx: TenantContext): Promise<StaffOverview> {
  return withTenant(ctx, async (tx) => {
    // users is joined through memberships: app_rw sees only users of this shop (RLS).
    const rows = await tx
      .select({
        id: staff.id,
        displayName: staff.displayName,
        active: staff.active,
        userId: staff.userId,
        userName: users.name,
        userEmail: users.email,
      })
      .from(staff)
      .leftJoin(
        memberships,
        and(eq(memberships.tenantId, staff.tenantId), eq(memberships.userId, staff.userId)),
      )
      .leftJoin(users, eq(users.id, memberships.userId))
      .orderBy(asc(staff.sortOrder), asc(staff.displayName), asc(staff.id));
    const links = await tx
      .select({ staffId: staffServices.staffId, serviceId: staffServices.serviceId })
      .from(staffServices);
    const serviceList = await tx
      .select({ id: services.id, name: services.name, active: services.active })
      .from(services)
      .orderBy(asc(services.sortOrder), asc(services.name), asc(services.id));
    const linkableMembers = await tx
      .select({
        userId: memberships.userId,
        name: users.name,
        email: users.email,
        role: memberships.role,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .leftJoin(
        staff,
        and(eq(staff.tenantId, memberships.tenantId), eq(staff.userId, memberships.userId)),
      )
      .where(isNull(staff.id))
      .orderBy(asc(users.name), asc(users.id));

    const servicesOf = new Map<string, string[]>();
    for (const link of links) {
      servicesOf.set(link.staffId, [...(servicesOf.get(link.staffId) ?? []), link.serviceId]);
    }
    const order = new Map(serviceList.map((s, i) => [s.id, i]));
    return {
      staff: rows.map((row) => ({
        ...row,
        serviceIds: (servicesOf.get(row.id) ?? []).sort(
          (a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0),
        ),
      })),
      services: serviceList,
      linkableMembers,
    };
  });
}

/** Maps DB refusals of staff writes to Thai field errors; anything else is rethrown. */
function mapStaffWriteError(error: unknown): never {
  if (isPgError(error, PG_ERROR.FOREIGN_KEY_VIOLATION, 'staff_services_service_fk')) {
    throw new AppError('VALIDATION', undefined, {
      fields: { serviceIds: t.serviceNotFound },
      cause: error,
    });
  }
  if (isPgError(error, PG_ERROR.FOREIGN_KEY_VIOLATION, 'staff_tenant_id_user_id_memberships_fk')) {
    throw new AppError('VALIDATION', undefined, {
      fields: { userId: t.userNotMember },
      cause: error,
    });
  }
  if (isPgError(error, PG_ERROR.UNIQUE_VIOLATION, 'staff_tenant_id_user_id_key')) {
    throw new AppError('CONFLICT', t.userAlreadyLinked, {
      fields: { userId: t.userAlreadyLinked },
      cause: error,
    });
  }
  throw error;
}

async function replaceServices(
  tx: TenantTx,
  tenantId: string,
  staffId: string,
  serviceIds: string[],
): Promise<void> {
  await tx.delete(staffServices).where(eq(staffServices.staffId, staffId));
  if (serviceIds.length > 0) {
    await tx
      .insert(staffServices)
      .values(serviceIds.map((serviceId) => ({ tenantId, staffId, serviceId })));
  }
}

/** Locks the provider row (404 when it is not in this shop) so concurrent edits serialize. */
async function lockStaff(tx: TenantTx, staffId: string): Promise<void> {
  const [row] = await tx
    .select({ id: staff.id })
    .from(staff)
    .where(eq(staff.id, staffId))
    .for('update');
  if (!row) throw new AppError('NOT_FOUND');
}

/** A provider without a login, created immediately (no invitation, no email). */
export async function createStaff(ctx: TenantContext, raw: unknown): Promise<{ id: string }> {
  const input = parseInput(createStaffSchema, raw);
  try {
    const id = await withTenant(ctx, async (tx) => {
      const [{ next }] = (await tx
        .select({ next: sql<number>`coalesce(max(${staff.sortOrder}), -1)::int + 1` })
        .from(staff)) as [{ next: number }];
      const [row] = await tx
        .insert(staff)
        .values({ tenantId: ctx.tenantId, displayName: input.displayName, sortOrder: next })
        .returning({ id: staff.id });
      await replaceServices(tx, ctx.tenantId, row!.id, input.serviceIds);
      return row!.id;
    });
    logger.info({ tenantId: ctx.tenantId, staffId: id, event: 'catalog.staff.created' });
    return { id };
  } catch (error) {
    mapStaffWriteError(error);
  }
}

export async function renameStaff(ctx: TenantContext, raw: unknown): Promise<void> {
  const { staffId, displayName } = parseInput(renameStaffSchema, raw);
  const [row] = await withTenant(ctx, (tx) =>
    tx.update(staff).set({ displayName }).where(eq(staff.id, staffId)).returning({ id: staff.id }),
  );
  if (!row) throw new AppError('NOT_FOUND');
}

/** Closing keeps the provider, its schedule and its appointments; it is just not offered. */
export async function setStaffActive(ctx: TenantContext, raw: unknown): Promise<void> {
  const { staffId, active } = parseInput(setStaffActiveSchema, raw);
  const [row] = await withTenant(ctx, (tx) =>
    tx.update(staff).set({ active }).where(eq(staff.id, staffId)).returning({ id: staff.id }),
  );
  if (!row) throw new AppError('NOT_FOUND');
  logger.info({ tenantId: ctx.tenantId, staffId, active, event: 'catalog.staff.active' });
}

export async function setStaffServices(ctx: TenantContext, raw: unknown): Promise<void> {
  const { staffId, serviceIds } = parseInput(setStaffServicesSchema, raw);
  try {
    await withTenant(ctx, async (tx) => {
      await lockStaff(tx, staffId);
      await replaceServices(tx, ctx.tenantId, staffId, serviceIds);
    });
  } catch (error) {
    mapStaffWriteError(error);
  }
}

/** `userId: null` unlinks. Membership and uniqueness are enforced by the FK / unique index. */
export async function linkStaffUser(ctx: TenantContext, raw: unknown): Promise<void> {
  const { staffId, userId } = parseInput(linkStaffUserSchema, raw);
  try {
    const [row] = await withTenant(ctx, (tx) =>
      tx.update(staff).set({ userId }).where(eq(staff.id, staffId)).returning({ id: staff.id }),
    );
    if (!row) throw new AppError('NOT_FOUND');
  } catch (error) {
    mapStaffWriteError(error);
  }
  logger.info({
    tenantId: ctx.tenantId,
    staffId,
    linked: userId !== null,
    event: 'catalog.staff.link',
  });
}
