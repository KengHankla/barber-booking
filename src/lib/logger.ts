import pino, { type DestinationStream, type Logger, type LoggerOptions } from 'pino';

/**
 * Structured JSON logging (architecture.md section 11). Bind `requestId` / `tenantId` with
 * `logger.child({...})`. Secrets and customer PII are redacted by path; still, do not pass
 * customer data to the logger on purpose.
 */

export type { Logger };

const REDACT_KEYS = [
  'password',
  'passwordHash',
  'password_hash',
  'token',
  'secret',
  'email',
  'phone',
  'customerEmail',
  'customerPhone',
  'customerName',
  'authorization',
  'cookie',
];

const REDACT_PATHS = [
  ...REDACT_KEYS,
  ...REDACT_KEYS.map((key) => `*.${key}`),
  'customer',
  '*.customer',
  'headers.authorization',
  'headers.cookie',
  'req.headers.authorization',
  'req.headers.cookie',
];

interface SafeError {
  type: string;
  message: string;
  pgCode?: string;
  stack?: string;
}

/**
 * Error serializer: keeps type, message and SQLSTATE but cuts the `params:` part that Drizzle
 * appends to "Failed query" messages (it can contain emails or password hashes). Causes are not
 * serialized for the same reason.
 */
export function serializeError(error: unknown): SafeError {
  if (!(error instanceof Error)) return { type: typeof error, message: '[non-error thrown]' };
  const message = error.message.split(/\r?\nparams:/)[0]!;
  let pgCode: string | undefined;
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) {
      pgCode = code;
      break;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return {
    type: error.name,
    message,
    ...(pgCode ? { pgCode } : {}),
    // Frames only: the stack header repeats the full (possibly multi-line) message.
    ...(error.stack
      ? {
          stack: error.stack
            .split('\n')
            .filter((line) => /^\s+at /.test(line))
            .join('\n'),
        }
      : {}),
  };
}

export function createLogger(
  options: Pick<LoggerOptions, 'level'> = {},
  destination?: DestinationStream,
): Logger {
  const config: LoggerOptions = {
    level: options.level ?? process.env.LOG_LEVEL ?? 'info',
    base: undefined,
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    serializers: { err: serializeError },
  };
  return destination ? pino(config, destination) : pino(config);
}

/** Process-wide logger. */
export const logger: Logger = createLogger();
