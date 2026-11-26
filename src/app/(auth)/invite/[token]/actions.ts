'use server';

import { toActionFailure, type ActionResult } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { getSessionUserId } from '@/server/auth/session';
import { acceptInvitation } from '@/server/modules/memberships/service';

/**
 * A3 accept invitation (US-03). Public action: the signed link is the credential; an existing
 * account must be logged in as the invited email (checked in the service).
 */
export async function acceptInvitationAction(
  token: string,
  input: { name?: string; password?: string },
): Promise<ActionResult<{ tenantSlug: string; email: string; newAccount: boolean }>> {
  try {
    const sessionUserId = await getSessionUserId();
    const result = await acceptInvitation({
      token: String(token),
      sessionUserId,
      name: input?.name,
      password: input?.password,
    });
    return {
      ok: true,
      data: { tenantSlug: result.tenantSlug, email: result.email, newAccount: !sessionUserId },
    };
  } catch (error) {
    const failure = toActionFailure(error);
    if (failure.status >= 500) {
      logger.error({ err: error, event: 'members.accept_failed' }, 'accept invitation failed');
    }
    return failure;
  }
}
