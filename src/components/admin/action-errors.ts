import type { ErrorBody } from '@/lib/errors';

/** Message shown above a form after a Server Action (success or failure). */
export type ActionNotice = { kind: 'success' | 'error'; text: string; details?: string[] } | null;

export interface FormFailure<K extends string> {
  /** For `form.setFields(...)`: error text under each known field. */
  fields: { name: K; errors: string[] }[];
  /** Field to focus (first error in form order), or null when the error is not about a field. */
  firstField: K | null;
  notice: Exclude<ActionNotice, null>;
}

/**
 * Maps the `error` of a failed ActionResult onto an antd Form (ADR-0008 guide):
 * - `fieldOrder` lists the form's field names in visual order (focus goes to the first error);
 * - field errors become inline errors plus a summary (`summary`, e.g. th.settings.errorSummary)
 *   that also lists them, so a screen reader hears everything once;
 * - errors without a field (CONFLICT, RATE_LIMITED, ...) show `error.message` only.
 * Field keys use the Zod path joined with "." (lib/errors fromZodError); keys that are not form
 * fields are still listed in the summary so no message is lost.
 */
export function toFormFailure<K extends string>(
  error: ErrorBody,
  fieldOrder: readonly K[],
  summary: string,
): FormFailure<K> {
  const all = error.fields ?? {};
  const fields = fieldOrder
    .filter((name) => all[name] !== undefined)
    .map((name) => ({ name, errors: [all[name]!] }));
  const details = Object.values(all);
  if (details.length === 0) {
    return { fields, firstField: null, notice: { kind: 'error', text: error.message } };
  }
  return {
    fields,
    firstField: fields[0]?.name ?? null,
    notice: { kind: 'error', text: fields.length > 0 ? summary : error.message, details },
  };
}
