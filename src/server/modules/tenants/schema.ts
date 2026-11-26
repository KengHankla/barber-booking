import { z } from 'zod';
import { th } from '@/i18n/th';
import { isValidZone } from '@/lib/time';
import { isReservedSlug } from './reserved-slugs';

/** Input validation for the tenants module (US-01). Safe to import from client components. */

export const PASSWORD_MIN_LENGTH = 10;
/** Upper bound keeps argon2 work per request bounded. */
export const PASSWORD_MAX_LENGTH = 128;
export const SHOP_NAME_MAX_LENGTH = 100;
export const OWNER_NAME_MAX_LENGTH = 100;
export const SLUG_MAX_LENGTH = 40;
/** Same regex as the DB check constraint tenants_slug_format (schema.md). */
export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
export const DEFAULT_TIMEZONE = 'Asia/Bangkok';

const t = th.signup.errors;

export const slugSchema = z
  .string({ error: t.slugFormat })
  .trim()
  .toLowerCase()
  .regex(SLUG_PATTERN, { error: t.slugFormat })
  .refine((slug) => !isReservedSlug(slug), { error: t.slugReserved });

export const emailSchema = z
  .string({ error: t.emailInvalid })
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: t.emailInvalid }).max(254, { error: t.emailInvalid }));

export const passwordSchema = z
  .string({ error: t.passwordTooShort(PASSWORD_MIN_LENGTH) })
  .min(PASSWORD_MIN_LENGTH, { error: t.passwordTooShort(PASSWORD_MIN_LENGTH) })
  .max(PASSWORD_MAX_LENGTH, { error: t.passwordTooLong(PASSWORD_MAX_LENGTH) });

export const timezoneSchema = z
  .string({ error: t.timezoneInvalid })
  .refine(isValidZone, { error: t.timezoneInvalid });

export const shopNameSchema = z
  .string({ error: t.shopNameRequired })
  .trim()
  .min(1, { error: t.shopNameRequired })
  .max(SHOP_NAME_MAX_LENGTH, { error: t.shopNameTooLong(SHOP_NAME_MAX_LENGTH) });

export const signupSchema = z.object({
  shopName: shopNameSchema,
  ownerName: z
    .string({ error: t.ownerNameRequired })
    .trim()
    .min(1, { error: t.ownerNameRequired })
    .max(OWNER_NAME_MAX_LENGTH, { error: t.ownerNameTooLong(OWNER_NAME_MAX_LENGTH) }),
  slug: slugSchema,
  email: emailSchema,
  password: passwordSchema,
  timezone: timezoneSchema,
});

export type SignupInput = z.input<typeof signupSchema>;
export type Signup = z.output<typeof signupSchema>;

/**
 * Shop settings the Owner may edit (US-09, T2.6): name and timezone only. Slug and currency are
 * not editable (no column grant either); booking time policy is system-wide config (10.1).
 */
export const shopSettingsSchema = z.object({
  name: shopNameSchema,
  timezone: timezoneSchema,
});

export type ShopSettingsInput = z.input<typeof shopSettingsSchema>;

/** Next slug to offer when one is taken: `name` -> `name-2`, `name-2` -> `name-3`. */
export function suggestSlug(slug: string): string {
  const match = /^(.*)-(\d+)$/.exec(slug);
  const base = match ? match[1]! : slug;
  const next = match ? Number(match[2]) + 1 : 2;
  const suffix = `-${next}`;
  return `${base.slice(0, SLUG_MAX_LENGTH - suffix.length).replace(/-+$/, '')}${suffix}`;
}
