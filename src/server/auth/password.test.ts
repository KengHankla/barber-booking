import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword, verifyAgainstDummy } from './password';

describe('password (argon2id, ADR-0006)', () => {
  it('hashes with argon2id and a random salt', async () => {
    const a = await hashPassword('correct horse battery');
    const b = await hashPassword('correct horse battery');
    expect(a).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(a).not.toBe(b);
  });

  it('verifies the right password and rejects a wrong one', async () => {
    const hash = await hashPassword('correct horse battery');
    expect(await verifyPassword(hash, 'correct horse battery')).toBe(true);
    expect(await verifyPassword(hash, 'correct horse batterx')).toBe(false);
  });

  it('returns false (not throw) for a malformed stored hash', async () => {
    expect(await verifyPassword('not-a-hash', 'whatever')).toBe(false);
  });

  it('verifyAgainstDummy always fails but does the same work (no user enumeration by timing)', async () => {
    expect(await verifyAgainstDummy('anything')).toBe(false);
  });
});
