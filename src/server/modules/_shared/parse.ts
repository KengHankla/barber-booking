import type { z } from 'zod';
import { fromZodError } from '@/lib/errors';

/** Validates service input at the module boundary: Zod failure -> AppError VALIDATION (422). */
export function parseInput<S extends z.ZodType>(schema: S, raw: unknown): z.output<S> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw fromZodError(parsed.error);
  return parsed.data;
}
