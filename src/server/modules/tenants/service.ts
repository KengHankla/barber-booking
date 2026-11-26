import { th } from '@/i18n/th';
import { AppError, fromZodError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { hashPassword } from '@/server/auth/password';
import { isPgError, PG_ERROR } from '@/server/db/errors';
import { findTenantBySlug } from './lookup';
import { insertShopWithOwner, type RegistrationDb } from './registration';
import { signupSchema, slugSchema, suggestSlug } from './schema';

/** Tenants module entry point (US-01). */

export interface TenantsDeps {
  /** System DB handle; defaults to the shared system client. Integration tests inject theirs. */
  db?: RegistrationDb;
}

export interface SignUpResult {
  tenantId: string;
  userId: string;
  slug: string;
}

/**
 * Validates, hashes the password (outside the transaction: argon2 is slow) and creates
 * tenant + owner + membership atomically. Throws AppError VALIDATION (422) or CONFLICT (409,
 * with `fields.slug` or `fields.email`). Concurrent signups for one slug: the unique index
 * decides, exactly one succeeds.
 */
export async function signUp(raw: unknown, deps: TenantsDeps = {}): Promise<SignUpResult> {
  const parsed = signupSchema.safeParse(raw);
  if (!parsed.success) throw fromZodError(parsed.error);
  const input = parsed.data;

  const passwordHash = await hashPassword(input.password);
  try {
    const { tenantId, userId } = await insertShopWithOwner(
      {
        shopName: input.shopName,
        slug: input.slug,
        timezone: input.timezone,
        ownerName: input.ownerName,
        email: input.email,
        passwordHash,
      },
      deps.db,
    );
    logger.info({ tenantId, userId, event: 'tenant.signup' }, 'shop created');
    return { tenantId, userId, slug: input.slug };
  } catch (error) {
    if (isPgError(error, PG_ERROR.UNIQUE_VIOLATION, 'tenants_slug_key')) {
      throw new AppError('CONFLICT', th.errors.CONFLICT, {
        fields: { slug: th.signup.errors.slugTaken(suggestSlug(input.slug)) },
        cause: error,
      });
    }
    if (isPgError(error, PG_ERROR.UNIQUE_VIOLATION, 'users_email_key')) {
      throw new AppError('CONFLICT', th.errors.CONFLICT, {
        fields: { email: th.signup.errors.emailTaken },
        cause: error,
      });
    }
    throw error;
  }
}

export type SlugAvailability =
  { available: true } | { available: false; reason: 'invalid' | 'taken'; message: string };

/** For the signup form's debounced check. Slugs are public (they are shop URLs). */
export async function checkSlugAvailability(
  raw: unknown,
  deps: TenantsDeps = {},
): Promise<SlugAvailability> {
  const parsed = slugSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      available: false,
      reason: 'invalid',
      message: parsed.error.issues[0]?.message ?? th.signup.errors.slugFormat,
    };
  }
  const existing = await findTenantBySlug(parsed.data, deps.db);
  if (existing) {
    return {
      available: false,
      reason: 'taken',
      message: th.signup.errors.slugTaken(suggestSlug(parsed.data)),
    };
  }
  return { available: true };
}
