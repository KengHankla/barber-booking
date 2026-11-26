import { randomBytes } from 'node:crypto';

/**
 * Customer-facing reference codes: 8 characters of Crockford base32 (schema.md, appointments).
 * The alphabet leaves out I, L, O and U so codes read aloud or typed from a phone are unambiguous.
 * 32^8 ~ 1.1e12 values; uniqueness per tenant is enforced by the DB (retry on conflict).
 */

export const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const REFERENCE_CODE_LENGTH = 8;

const CANONICAL = /^[0-9A-HJKMNP-TV-Z]{8}$/;

/** `random(n)` returns n random bytes; injectable for tests. */
export function generateReferenceCode(
  random: (size: number) => Uint8Array = (size) => randomBytes(size),
): string {
  const bytes = random(REFERENCE_CODE_LENGTH);
  let code = '';
  for (let i = 0; i < REFERENCE_CODE_LENGTH; i++) {
    // 256 is a multiple of 32, so taking the low 5 bits is unbiased.
    code += CROCKFORD_ALPHABET[bytes[i]! & 31];
  }
  return code;
}

export function isReferenceCode(value: string): boolean {
  return CANONICAL.test(value);
}

/**
 * Turns what a customer typed into the canonical code: upper case, hyphens/spaces removed,
 * O -> 0 and I/L -> 1 (Crockford decoding rules). Returns null if it still is not a valid code.
 */
export function normalizeReferenceCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return isReferenceCode(code) ? code : null;
}
