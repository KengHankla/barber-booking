import { and, eq, gt, isNull } from 'drizzle-orm';
import { th } from '@/i18n/th';
import { AppError, fromZodError } from '@/lib/errors';
import { parseLinkToken, verifyLink } from '@/lib/links';
import { systemClock, type Clock } from '@/server/adapters/clock';
import { hashPassword } from '@/server/auth/password';
import type { Database } from '@/server/db/connection';
import { isPgError, PG_ERROR } from '@/server/db/errors';
import { invitations, memberships, tenants, users, type MemberRole } from '@/server/db/schema';
import { getSystemDb } from '@/server/db/system';
import { newAccountSchema } from './schema';

/**
 * Accepting an invitation (US-03). There is no tenant context yet (the link is the only
 * credential), so this file uses the SYSTEM client; it is on the ESLint allowlist.
 *
 * Link = `{invitationId}.{hmac}` with version = expires_at in ms (ADR-0006). Used / revoked /
 * expired is decided by the DB: the conditional UPDATE below must claim exactly one row, so two
 * concurrent accepts of one link cannot both succeed.
 */

export interface AcceptanceDeps {
  db?: Database;
  clock?: Clock;
}

export function invitationLinkVersion(expiresAt: Date): number {
  return expiresAt.getTime();
}

export interface InvitationView {
  id: string;
  tenantName: string;
  tenantSlug: string;
  email: string;
  role: MemberRole;
  expiresAt: Date;
}

export type InvitationLookup =
  { status: 'valid'; invitation: InvitationView; accountExists: boolean } | { status: 'invalid' };

async function loadValidInvitation(
  token: string,
  db: Database,
  now: Date,
): Promise<InvitationView | null> {
  const parsed = parseLinkToken(token);
  if (!parsed) return null;
  const [row] = await db
    .select({
      id: invitations.id,
      email: invitations.email,
      role: invitations.role,
      expiresAt: invitations.expiresAt,
      acceptedAt: invitations.acceptedAt,
      revokedAt: invitations.revokedAt,
      tenantName: tenants.name,
      tenantSlug: tenants.slug,
    })
    .from(invitations)
    .innerJoin(tenants, eq(tenants.id, invitations.tenantId))
    .where(eq(invitations.id, parsed.id))
    .limit(1);
  if (!row) return null;
  const version = invitationLinkVersion(row.expiresAt);
  if (!verifyLink({ kind: 'invitation', token, version })) return null;
  if (row.acceptedAt || row.revokedAt || row.expiresAt.getTime() <= now.getTime()) return null;
  return {
    id: row.id,
    tenantName: row.tenantName,
    tenantSlug: row.tenantSlug,
    email: row.email,
    role: row.role,
    expiresAt: row.expiresAt,
  };
}

/** For the invite page: same answer for every kind of unusable link. */
export async function getInvitationForToken(
  token: string,
  { db = getSystemDb(), clock = systemClock }: AcceptanceDeps = {},
): Promise<InvitationLookup> {
  const invitation = await loadValidInvitation(token, db, clock.now());
  if (!invitation) return { status: 'invalid' };
  const [account] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, invitation.email))
    .limit(1);
  return { status: 'valid', invitation, accountExists: Boolean(account) };
}

export interface AcceptInvitationInput {
  token: string;
  /** Logged-in user accepting with an existing account (must own the invited email). */
  sessionUserId?: string | null;
  /** New account fields (when not logged in). */
  name?: string;
  password?: string;
}

export interface AcceptInvitationResult {
  userId: string;
  email: string;
  tenantSlug: string;
}

export async function acceptInvitation(
  input: AcceptInvitationInput,
  { db = getSystemDb(), clock = systemClock }: AcceptanceDeps = {},
): Promise<AcceptInvitationResult> {
  const now = clock.now();
  const invitation = await loadValidInvitation(input.token, db, now);
  if (!invitation) throw new AppError('NOT_FOUND', th.invite.invalid);

  let newAccount: { name: string; passwordHash: string } | null = null;
  if (!input.sessionUserId) {
    const parsed = newAccountSchema.safeParse({ name: input.name, password: input.password });
    if (!parsed.success) throw fromZodError(parsed.error);
    // argon2 is slow: hash before opening the transaction.
    newAccount = { name: parsed.data.name, passwordHash: await hashPassword(parsed.data.password) };
  }

  try {
    return await db.transaction(async (tx) => {
      const [claimed] = await tx
        .update(invitations)
        .set({ acceptedAt: now })
        .where(
          and(
            eq(invitations.id, invitation.id),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
            gt(invitations.expiresAt, now),
          ),
        )
        .returning({
          tenantId: invitations.tenantId,
          email: invitations.email,
          role: invitations.role,
        });
      if (!claimed) throw new AppError('NOT_FOUND', th.invite.invalid);

      let userId: string;
      if (newAccount) {
        const [created] = await tx
          .insert(users)
          .values({
            email: claimed.email,
            name: newAccount.name,
            passwordHash: newAccount.passwordHash,
          })
          .returning({ id: users.id });
        userId = created!.id;
      } else {
        const [me] = await tx
          .select({ id: users.id, email: users.email })
          .from(users)
          .where(eq(users.id, input.sessionUserId!))
          .limit(1);
        if (!me || me.email.toLowerCase() !== claimed.email.toLowerCase()) {
          throw new AppError('FORBIDDEN', th.invite.wrongAccount(claimed.email));
        }
        userId = me.id;
      }

      await tx
        .insert(memberships)
        .values({ tenantId: claimed.tenantId, userId, role: claimed.role });
      return { userId, email: claimed.email, tenantSlug: invitation.tenantSlug };
    });
  } catch (error) {
    if (isPgError(error, PG_ERROR.UNIQUE_VIOLATION, 'users_email_key')) {
      throw new AppError('CONFLICT', th.invite.existingAccount, { cause: error });
    }
    if (isPgError(error, PG_ERROR.UNIQUE_VIOLATION, 'memberships_tenant_id_user_id_key')) {
      throw new AppError('CONFLICT', th.invite.alreadyMember, { cause: error });
    }
    throw error;
  }
}
