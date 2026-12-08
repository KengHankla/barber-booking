import { describe, expect, it } from 'vitest';
import { createReferenceCode } from './book';

describe('reference codes', () => {
  it('uses eight unambiguous Crockford base32 characters', () => {
    const code = createReferenceCode();
    expect(code).toMatch(/^[0-9ABCDEFGHJKMNPQRSTVWXYZ]{8}$/);
    expect(code).not.toMatch(/[ILOU]/);
  });
});
