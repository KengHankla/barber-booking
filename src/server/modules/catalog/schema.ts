import { z } from 'zod';
import { th } from '@/i18n/th';
import { parseMoneyInput } from '@/lib/money';

/**
 * Input validation for the catalog module (US-05 services, US-06 providers). Safe to import from
 * client components. Limits mirror the DB checks (services_duration_check etc.) so users get a
 * Thai message before the database has to refuse anything.
 */

export const SERVICE_NAME_MAX_LENGTH = 100;
export const SERVICE_DURATION_MIN = 5;
export const SERVICE_DURATION_MAX = 480;
export const STAFF_NAME_MAX_LENGTH = 60;
/** Upper bound on ids in one request (a shop never has this many services). */
const MAX_IDS = 200;

const ts = th.services.errors;

const formValue = z.union([z.string(), z.number()]);

const durationSchema = formValue.transform((value, ctx) => {
  const text = String(value).trim();
  if (text === '') {
    ctx.addIssue({ code: 'custom', message: ts.durationRequired });
    return z.NEVER;
  }
  const minutes = Number(text);
  if (Number.isFinite(minutes) && minutes <= 0) {
    ctx.addIssue({ code: 'custom', message: ts.durationPositive });
    return z.NEVER;
  }
  if (!/^\d+$/.test(text)) {
    ctx.addIssue({ code: 'custom', message: ts.durationInteger });
    return z.NEVER;
  }
  if (minutes < SERVICE_DURATION_MIN) {
    ctx.addIssue({ code: 'custom', message: ts.durationMin });
    return z.NEVER;
  }
  if (minutes > SERVICE_DURATION_MAX) {
    ctx.addIssue({ code: 'custom', message: ts.durationMax });
    return z.NEVER;
  }
  return minutes;
});

/** Major units as typed (string or number). Kept as given so re-validation is idempotent. */
const priceSchema = formValue.superRefine((value, ctx) => {
  const parsed = parseMoneyInput(value);
  if (parsed.ok) return;
  const message = {
    empty: ts.priceRequired,
    negative: ts.priceNegative,
    format: ts.priceFormat,
    tooLarge: ts.priceTooLarge,
  }[parsed.reason];
  ctx.addIssue({ code: 'custom', message });
});

/** Empty or absent = no deposit (0). */
const depositSchema = formValue.optional().superRefine((value, ctx) => {
  if (value === undefined) return;
  const parsed = parseMoneyInput(value);
  if (parsed.ok || parsed.reason === 'empty') return;
  const message = {
    negative: ts.depositNegative,
    format: ts.depositFormat,
    tooLarge: ts.depositAbovePrice,
  }[parsed.reason];
  ctx.addIssue({ code: 'custom', message });
});

/** Minor units of a value that already passed priceSchema/depositSchema (empty = 0). */
function toMinor(value: string | number | undefined): number {
  if (value === undefined) return 0;
  const parsed = parseMoneyInput(value);
  return parsed.ok ? parsed.minor : 0;
}

const serviceFields = {
  name: z
    .string({ error: ts.nameRequired })
    .trim()
    .min(1, { error: ts.nameRequired })
    .max(SERVICE_NAME_MAX_LENGTH, { error: ts.nameTooLong(SERVICE_NAME_MAX_LENGTH) }),
  durationMinutes: durationSchema,
  price: priceSchema,
  deposit: depositSchema,
  active: z.boolean().default(true),
};

function depositNotAbovePrice(
  input: { price: string | number; deposit?: string | number | undefined },
  ctx: z.RefinementCtx,
): void {
  if (toMinor(input.deposit) > toMinor(input.price)) {
    ctx.addIssue({ code: 'custom', path: ['deposit'], message: ts.depositAbovePrice });
  }
}

/**
 * Service form (US-05). Output keeps the typed money values, so parsing the output again gives
 * the same result (tenantAction validates, then the service validates again). Convert with
 * `serviceValues` right before writing.
 */
export const createServiceSchema = z.object(serviceFields).superRefine(depositNotAbovePrice);
export type CreateServiceInput = z.input<typeof createServiceSchema>;

export const updateServiceSchema = z
  .object({ serviceId: z.uuid(), ...serviceFields })
  .superRefine(depositNotAbovePrice);
export type UpdateServiceInput = z.input<typeof updateServiceSchema>;

/** Parsed form -> DB values: money in integer minor units (schema.md section 1). */
export function serviceValues<T extends z.output<typeof createServiceSchema>>({
  price,
  deposit,
  ...rest
}: T): Omit<T, 'price' | 'deposit'> & { priceMinor: number; depositMinor: number } {
  return { ...rest, priceMinor: toMinor(price), depositMinor: toMinor(deposit) };
}

export const setServiceActiveSchema = z.object({ serviceId: z.uuid(), active: z.boolean() });

// Providers (US-06)

const tsf = th.staff.errors;

const displayNameSchema = z
  .string({ error: tsf.nameRequired })
  .trim()
  .min(1, { error: tsf.nameRequired })
  .max(STAFF_NAME_MAX_LENGTH, { error: tsf.nameTooLong(STAFF_NAME_MAX_LENGTH) });

const serviceIdsSchema = z
  .array(z.uuid())
  .max(MAX_IDS)
  .transform((ids) => [...new Set(ids)]);

/** A provider without a login: a name is enough (decisions.md round 2). */
export const createStaffSchema = z.object({
  displayName: displayNameSchema,
  serviceIds: serviceIdsSchema.default([]),
});
export type CreateStaffInput = z.input<typeof createStaffSchema>;

export const renameStaffSchema = z.object({ staffId: z.uuid(), displayName: displayNameSchema });
export const setStaffActiveSchema = z.object({ staffId: z.uuid(), active: z.boolean() });
/** `userId: null` unlinks. The DB FK/unique decide membership and "one provider per user". */
export const linkStaffUserSchema = z.object({ staffId: z.uuid(), userId: z.uuid().nullable() });
export const setStaffServicesSchema = z.object({
  staffId: z.uuid(),
  serviceIds: serviceIdsSchema,
});
