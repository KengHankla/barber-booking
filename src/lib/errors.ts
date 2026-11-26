import type { z } from 'zod';
import { th } from '@/i18n/th';

/**
 * Single error shape of the system (architecture.md section 3): `{ code, message, fields? }`.
 * Services throw AppError; entry points (route handlers, tenantAction) turn it into a response.
 */

export const ERROR_CODES = [
  'VALIDATION',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'SLOT_TAKEN',
  'RATE_LIMITED',
  'INTERNAL',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** Field path (dot separated) -> Thai message for that field. */
export type FieldErrors = Record<string, string>;

export interface ErrorBody {
  code: ErrorCode;
  message: string;
  fields?: FieldErrors;
}

const HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION: 422,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  SLOT_TAKEN: 409,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

export class AppError extends Error {
  override name = 'AppError';
  readonly code: ErrorCode;
  readonly fields?: FieldErrors;

  constructor(
    code: ErrorCode,
    message?: string,
    options: { fields?: FieldErrors; cause?: unknown } = {},
  ) {
    super(message ?? th.errors[code], { cause: options.cause });
    this.code = code;
    if (options.fields) this.fields = options.fields;
  }
}

export function isAppError(error: unknown, code?: ErrorCode): error is AppError {
  return error instanceof AppError && (code === undefined || error.code === code);
}

export function httpStatusOf(code: ErrorCode): number {
  return HTTP_STATUS[code];
}

/** Response body. Unknown errors become INTERNAL without leaking their message. */
export function toErrorBody(error: unknown): ErrorBody {
  if (!isAppError(error)) return { code: 'INTERNAL', message: th.errors.INTERNAL };
  return {
    code: error.code,
    message: error.message,
    ...(error.fields ? { fields: error.fields } : {}),
  };
}

/**
 * Result of a Server Action (actions return errors instead of throwing so the client can show
 * them). `status` is the HTTP-equivalent status, used by the endpoint matrix test (T1.12).
 */
export type ActionResult<T> =
  { ok: true; data: T } | { ok: false; status: number; error: ErrorBody };

export function toActionFailure(error: unknown): { ok: false; status: number; error: ErrorBody } {
  const body = toErrorBody(error);
  return { ok: false, status: httpStatusOf(body.code), error: body };
}

/** VALIDATION error keeping the first message of each field (Zod messages are Thai). */
export function fromZodError(error: z.ZodError): AppError {
  const fields: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join('.') || '_';
    fields[key] ??= issue.message;
  }
  return new AppError('VALIDATION', undefined, { fields });
}
