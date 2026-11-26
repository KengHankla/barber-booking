import { describe, expect, it } from 'vitest';
import {
  CROCKFORD_ALPHABET,
  generateReferenceCode,
  isReferenceCode,
  normalizeReferenceCode,
} from './ids';

describe('generateReferenceCode', () => {
  it('is 8 characters of Crockford base32 (schema.md appointments.reference_code)', () => {
    for (let i = 0; i < 200; i++) {
      expect(generateReferenceCode()).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    }
  });

  it('never contains the ambiguous letters I, L, O, U', () => {
    const all = Array.from({ length: 2000 }, () => generateReferenceCode()).join('');
    expect(all).not.toMatch(/[ILOU]/);
  });

  it('uses the whole alphabet', () => {
    const seen = new Set(Array.from({ length: 2000 }, () => generateReferenceCode()).join(''));
    expect(seen.size).toBe(32);
  });

  it('uses the injected random source', () => {
    expect(generateReferenceCode((n) => new Uint8Array(n))).toBe('00000000');
    expect(generateReferenceCode((n) => new Uint8Array(n).fill(255))).toBe('ZZZZZZZZ');
  });
});

describe('CROCKFORD_ALPHABET', () => {
  it('is the Crockford set', () => {
    expect(CROCKFORD_ALPHABET).toBe('0123456789ABCDEFGHJKMNPQRSTVWXYZ');
  });
});

describe('normalizeReferenceCode', () => {
  it('accepts lowercase, hyphens and spaces typed by a customer', () => {
    expect(normalizeReferenceCode(' ab12-cd34 ')).toBe('AB12CD34');
  });

  it('maps look-alike letters per Crockford (O->0, I/L->1)', () => {
    expect(normalizeReferenceCode('OIL2345Z')).toBe('0112345Z');
  });

  it('returns null for invalid input', () => {
    expect(normalizeReferenceCode('ABC')).toBeNull();
    expect(normalizeReferenceCode('ABCDEFGU')).toBeNull();
    expect(normalizeReferenceCode('ABCDEFGHJ')).toBeNull();
  });
});

describe('isReferenceCode', () => {
  it('accepts only the canonical form', () => {
    expect(isReferenceCode('AB12CD34')).toBe(true);
    expect(isReferenceCode('ab12cd34')).toBe(false);
    expect(isReferenceCode('AB12CD3U')).toBe(false);
    expect(isReferenceCode('AB12CD3')).toBe(false);
  });
});
