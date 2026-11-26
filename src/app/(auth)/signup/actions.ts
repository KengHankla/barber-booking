'use server';

import { toActionFailure, type ActionResult } from '@/lib/errors';
import { logger } from '@/lib/logger';
import type { SignupInput } from '@/server/modules/tenants/schema';
import {
  checkSlugAvailability,
  signUp,
  type SlugAvailability,
} from '@/server/modules/tenants/service';

/** US-01. Public actions (no session): validation happens in the service. */

export async function signupAction(input: SignupInput): Promise<ActionResult<{ slug: string }>> {
  try {
    const { slug } = await signUp(input);
    return { ok: true, data: { slug } };
  } catch (error) {
    const failure = toActionFailure(error);
    if (failure.status >= 500) logger.error({ err: error, event: 'tenant.signup_failed' });
    return failure;
  }
}

export async function checkSlugAction(slug: string): Promise<SlugAvailability> {
  return checkSlugAvailability(slug);
}
