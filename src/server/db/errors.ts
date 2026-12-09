import { AppError } from '@/lib/errors';

/**
 * Single place that maps PostgreSQL errors (ADR-0001). Drizzle wraps driver errors
 * (`DrizzleQueryError`) so the original postgres.js error is found by walking `cause`.
 */

export const PG_ERROR = {
  UNIQUE_VIOLATION: '23505',
  FOREIGN_KEY_VIOLATION: '23503',
  CHECK_VIOLATION: '23514',
  EXCLUSION_VIOLATION: '23P01',
  /** One side of two transactions waiting on each other (rows they just inserted). */
  DEADLOCK_DETECTED: '40P01',
  INSUFFICIENT_PRIVILEGE: '42501',
} as const;

export type PgErrorCode = (typeof PG_ERROR)[keyof typeof PG_ERROR];

export interface PgErrorInfo {
  code: string;
  constraint?: string;
}

const MAX_CAUSE_DEPTH = 5;

/** Returns SQLSTATE and constraint name of the underlying PostgreSQL error, if any. */
export function getPgError(error: unknown): PgErrorInfo | undefined {
  let current: unknown = error;
  for (let depth = 0; depth <= MAX_CAUSE_DEPTH && current; depth++) {
    if (typeof current === 'object') {
      const candidate = current as { code?: unknown; constraint_name?: unknown; cause?: unknown };
      if (typeof candidate.code === 'string' && /^[0-9A-Z]{5}$/.test(candidate.code)) {
        return {
          code: candidate.code,
          ...(typeof candidate.constraint_name === 'string'
            ? { constraint: candidate.constraint_name }
            : {}),
        };
      }
      current = candidate.cause;
    } else {
      return undefined;
    }
  }
  return undefined;
}

/** True when `error` is a PostgreSQL error with `code` (and, if given, on `constraint`). */
export function isPgError(error: unknown, code: PgErrorCode, constraint?: string): boolean {
  const info = getPgError(error);
  if (!info || info.code !== code) return false;
  return constraint === undefined || info.constraint === constraint;
}

/** Map the appointment overlap invariant at one boundary; never expose driver details. */
export function mapDatabaseError(error: unknown): Error | undefined {
  if (isPgError(error, PG_ERROR.EXCLUSION_VIOLATION)) return new AppError('SLOT_TAKEN');
  return undefined;
}
