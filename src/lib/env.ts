import { z } from 'zod';

/**
 * Server environment, validated once with Zod.
 *
 * Invalid or missing values throw `EnvError` whose message names each bad variable and the reason
 * but never echoes the value (values may be secrets). `next.config.ts` calls `getEnv()` so
 * `next dev` / `next build` / `next start` refuse to start with a clear message.
 */

const postgresUrl = z.url({
  protocol: /^postgres(ql)?$/,
  error: 'must be a postgres:// connection URL',
});

const secret = z
  .string({ error: 'is required' })
  .min(32, { error: 'must be at least 32 characters (generate with: openssl rand -base64 48)' });

/**
 * Optional whole-number setting (BOOKING_*): unset or blank -> `fallback`; otherwise must be
 * an integer accepted by `isAllowed`. Only the variable name and rule appear in errors.
 */
function intSetting(fallback: number, isAllowed: (n: number) => boolean, error: string) {
  return z.preprocess(
    (value) =>
      value === undefined || (typeof value === 'string' && value.trim() === '')
        ? String(fallback)
        : value,
    z
      .string()
      .trim()
      .regex(/^-?\d+$/, { error })
      .transform(Number)
      .refine(isAllowed, { error }),
  );
}

const inRange = (min: number, max: number, fallback: number) =>
  intSetting(fallback, (n) => n >= min && n <= max, `must be an integer from ${min} to ${max}`);

/** Slot step must divide an hour so slots line up on the clock (architecture.md 10.1). */
export const SLOT_STEP_CHOICES = [5, 10, 15, 20, 30, 60] as const;

/**
 * Booking time policy, one value for the whole system (decisions.md round 2, architecture.md
 * 10.1). All optional; out-of-range values stop the app from starting. Read through
 * `getBookingPolicy` (src/server/config/booking-policy.ts), never directly.
 */
const bookingShape = {
  BOOKING_HOLD_MINUTES: inRange(1, 60, 10),
  BOOKING_REMINDER_HOURS_BEFORE: inRange(1, 168, 24),
  BOOKING_CANCEL_DEADLINE_HOURS: inRange(0, 168, 24),
  BOOKING_MIN_NOTICE_MINUTES: inRange(0, 10_080, 120),
  BOOKING_MAX_ADVANCE_DAYS: inRange(1, 365, 60),
  BOOKING_SLOT_STEP_MINUTES: intSetting(
    30,
    (n) => (SLOT_STEP_CHOICES as readonly number[]).includes(n),
    `must be one of ${SLOT_STEP_CHOICES.join(', ')}`,
  ),
};

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /** App connection as role `app_rw` (NOBYPASSRLS). Used by `withTenant`. */
  DATABASE_URL: postgresUrl,
  /** Table-owner connection: migrations and the allowlisted system client (bypasses RLS). */
  DATABASE_SYSTEM_URL: postgresUrl,
  /** Auth.js JWT secret (ADR-0006). */
  AUTH_SECRET: secret,
  /** HMAC key for customer/invitation links (ADR-0006). */
  LINK_SECRET: secret,
  /**
   * Public base URL for Auth.js (next-auth v4 reads it from process.env). Set it in production
   * unless the host is trusted automatically (Vercel). Unset locally = http://localhost:3000.
   */
  NEXTAUTH_URL: z
    .url({ protocol: /^https?$/, error: 'must be an http(s) URL, e.g. https://demo.example' })
    .optional(),
  /**
   * Which proxy header carries the client IP for rate limits (src/server/auth/client-ip.ts):
   * `none` (default, trust no header), `vercel`, or `hops:N` (N trusted proxies append to
   * X-Forwarded-For). Keep in sync with TRUST_PROXY_PATTERN there.
   */
  TRUST_PROXY: z
    .string()
    .regex(/^(none|vercel|hops:([1-9]|10))$/, {
      error: 'must be "none", "vercel" or "hops:N" with N from 1 to 10',
    })
    .default('none'),
  /** pino level (src/lib/logger.ts). Default `info`. */
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'], {
      error: 'must be one of fatal, error, warn, info, debug, trace, silent',
    })
    .optional(),
  ...bookingShape,
});

export type Env = z.infer<typeof envSchema>;

/** Subset needed by DB scripts (migrate/reset), so they can run without app secrets. */
export const dbEnvSchema = envSchema.pick({
  NODE_ENV: true,
  DATABASE_URL: true,
  DATABASE_SYSTEM_URL: true,
});

export type DbEnv = z.infer<typeof dbEnvSchema>;

/** BOOKING_* only, so the policy can be read without the app secrets (unit tests, scripts). */
export const bookingEnvSchema = z.object(bookingShape);

export type BookingEnv = z.infer<typeof bookingEnvSchema>;

export class EnvError extends Error {
  override name = 'EnvError';
}

export function parseEnv(source: Record<string, string | undefined>): Env {
  return parseWith(envSchema, source);
}

export function parseBookingEnv(source: Record<string, string | undefined>): BookingEnv {
  return parseWith(bookingEnvSchema, source);
}

export function parseDbEnv(source: Record<string, string | undefined>): DbEnv {
  return parseWith(dbEnvSchema, source);
}

function parseWith<S extends z.ZodType>(
  schema: S,
  source: Record<string, string | undefined>,
): z.infer<S> {
  const result = schema.safeParse(source);
  if (result.success) return result.data;

  const lines = result.error.issues.map((issue) => {
    const key = issue.path.join('.') || '(root)';
    const message = issue.code === 'invalid_type' ? 'is required' : issue.message;
    return `  - ${key}: ${message}`;
  });
  throw new EnvError(
    `Invalid environment variables:\n${lines.join('\n')}\nSee .env.example for the expected variables.`,
  );
}

let cached: Env | undefined;

/** Parsed env, cached after the first successful call. Lazy so pure unit tests need no env. */
export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
