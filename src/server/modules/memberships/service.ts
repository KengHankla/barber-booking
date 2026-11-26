import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { th } from '@/i18n/th';
import { AppError, fromZodError } from '@/lib/errors';
import { signLink } from '@/lib/links';
import { logger } from '@/lib/logger';
import { systemClock, type Clock } from '@/server/adapters/clock';
import { isPgError, PG_ERROR } from '@/server/db/errors';
import { invitations, memberships, tenants, users, type MemberRole } from '@/server/db/schema';
import { withTenant, type TenantTx } from '@/server/db/tenant';
import type { TenantContext } from '@/server/modules/_shared/context';
import { invitationLinkVersion } from './acceptance';
import {
  changeRoleSchema,
  inviteSchema,
  removeMemberSchema,
  revokeInvitationSchema,
} from './schema';

/**
 * Memberships module entry point (US-03, T1.11). Functions take the TenantContext built by
 * `tenantAction` (which already checked `members.manage`); RLS limits every query to the shop.
 */

export {
  acceptInvitation,
  getInvitationForToken,
  type AcceptInvitationInput,
  type InvitationLookup,
} from './acceptance';

export const INVITATION_TTL_DAYS = 7;

interface Deps {
  clock?: Clock;
}

function parse<S extends z.ZodType>(schema: S, raw: unknown): z.output<S> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw fromZodError(parsed.error);
  return parsed.data;
}

function invitationToken(id: string, expiresAt: Date): string {
  return signLink({ kind: 'invitation', id, version: invitationLinkVersion(expiresAt) });
}

export async function createInvitation(
  ctx: TenantContext,
  raw: unknown,
  { clock = systemClock }: Deps = {},
): Promise<{ invitationId: string; token: string; expiresAt: Date }> {
  const input = parse(inviteSchema, raw);
  if (!ctx.userId) throw new AppError('UNAUTHORIZED');
  const expiresAt = new Date(clock.now().getTime() + INVITATION_TTL_DAYS * 86_400_000);

  try {
    const row = await withTenant(ctx, async (tx) => {
      const [member] = await tx
        .select({ id: memberships.id })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(eq(users.email, input.email))
        .limit(1);
      if (member) {
        throw new AppError('CONFLICT', th.errors.CONFLICT, {
          fields: { email: th.members.errors.alreadyMember },
        });
      }
      const [created] = await tx
        .insert(invitations)
        .values({
          tenantId: ctx.tenantId,
          email: input.email,
          role: input.role,
          invitedBy: ctx.userId!,
          expiresAt,
        })
        .returning({ id: invitations.id, expiresAt: invitations.expiresAt });
      return created!;
    });
    logger.info({ tenantId: ctx.tenantId, invitationId: row.id, event: 'members.invited' });
    return { invitationId: row.id, token: invitationToken(row.id, row.expiresAt), expiresAt };
  } catch (error) {
    if (isPgError(error, PG_ERROR.UNIQUE_VIOLATION, 'invitations_open_email_key')) {
      throw new AppError('CONFLICT', th.errors.CONFLICT, {
        fields: { email: th.members.errors.alreadyInvited },
        cause: error,
      });
    }
    throw error;
  }
}

export interface TeamMember {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  role: MemberRole;
}

export interface OpenInvitation {
  id: string;
  email: string;
  role: MemberRole;
  expiresAt: Date;
  expired: boolean;
  /** Whole days left (0 = expires today), for "หมดอายุใน n วัน". */
  expiresInDays: number;
  token: string;
}

export async function listTeam(
  ctx: TenantContext,
  { clock = systemClock }: Deps = {},
): Promise<{ members: TeamMember[]; invitations: OpenInvitation[] }> {
  const now = clock.now().getTime();
  return withTenant(ctx, async (tx) => {
    const members = await tx
      .select({
        membershipId: memberships.id,
        userId: users.id,
        name: users.name,
        email: users.email,
        role: memberships.role,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .orderBy(asc(memberships.role), asc(users.name));
    const open = await tx
      .select({
        id: invitations.id,
        email: invitations.email,
        role: invitations.role,
        expiresAt: invitations.expiresAt,
      })
      .from(invitations)
      .where(and(isNull(invitations.acceptedAt), isNull(invitations.revokedAt)))
      .orderBy(asc(invitations.createdAt));
    return {
      members,
      invitations: open.map((inv) => ({
        ...inv,
        expired: inv.expiresAt.getTime() <= now,
        expiresInDays: Math.max(0, Math.floor((inv.expiresAt.getTime() - now) / 86_400_000)),
        token: invitationToken(inv.id, inv.expiresAt),
      })),
    };
  });
}

/**
 * Locks the tenant row so concurrent role changes/removals in one shop run one at a time; the
 * owner count read afterwards is then stable (schema.md, memberships).
 */
async function lockTenant(tx: TenantTx, tenantId: string): Promise<void> {
  await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, tenantId)).for('update');
}

async function loadMembership(tx: TenantTx, membershipId: string) {
  const [row] = await tx
    .select({ id: memberships.id, role: memberships.role })
    .from(memberships)
    .where(eq(memberships.id, membershipId))
    .limit(1);
  if (!row) throw new AppError('NOT_FOUND');
  return row;
}

async function assertNotLastOwner(tx: TenantTx): Promise<void> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(memberships)
    .where(eq(memberships.role, 'owner'));
  if ((row?.n ?? 0) <= 1) throw new AppError('CONFLICT', th.members.lastOwner);
}

export async function changeMemberRole(ctx: TenantContext, raw: unknown): Promise<void> {
  const input = parse(changeRoleSchema, raw);
  await withTenant(ctx, async (tx) => {
    await lockTenant(tx, ctx.tenantId);
    const target = await loadMembership(tx, input.membershipId);
    if (target.role === input.role) return;
    if (target.role === 'owner') await assertNotLastOwner(tx);
    await tx
      .update(memberships)
      .set({ role: input.role })
      .where(eq(memberships.id, input.membershipId));
  });
  logger.info({ tenantId: ctx.tenantId, membershipId: input.membershipId, event: 'members.role' });
}

/** Removes a membership. Linked provider rows stay (FK sets staff.user_id to NULL). */
export async function removeMember(ctx: TenantContext, raw: unknown): Promise<void> {
  const input = parse(removeMemberSchema, raw);
  await withTenant(ctx, async (tx) => {
    await lockTenant(tx, ctx.tenantId);
    const target = await loadMembership(tx, input.membershipId);
    if (target.role === 'owner') await assertNotLastOwner(tx);
    await tx.delete(memberships).where(eq(memberships.id, input.membershipId));
  });
  logger.info({
    tenantId: ctx.tenantId,
    membershipId: input.membershipId,
    event: 'members.removed',
  });
}

export async function revokeInvitation(
  ctx: TenantContext,
  raw: unknown,
  { clock = systemClock }: Deps = {},
): Promise<void> {
  const input = parse(revokeInvitationSchema, raw);
  const [row] = await withTenant(ctx, (tx) =>
    tx
      .update(invitations)
      .set({ revokedAt: clock.now() })
      .where(
        and(
          eq(invitations.id, input.invitationId),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
        ),
      )
      .returning({ id: invitations.id }),
  );
  if (!row) throw new AppError('NOT_FOUND');
}
