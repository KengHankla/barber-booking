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
});

export type Env = z.infer<typeof envSchema>;

/** Subset needed by DB scripts (migrate/reset), so they can run without app secrets. */
export const dbEnvSchema = envSchema.pick({
  NODE_ENV: true,
  DATABASE_URL: true,
  DATABASE_SYSTEM_URL: true,
});

export type DbEnv = z.infer<typeof dbEnvSchema>;

export class EnvError extends Error {
  override name = 'EnvError';
}

export function parseEnv(source: Record<string, string | undefined>): Env {
  return parseWith(envSchema, source);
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
