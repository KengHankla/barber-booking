import { describe, expect, it, vi } from 'vitest';

// Wrap timingSafeEqual in a spy so the test can prove the comparison is constant-time.
vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return { ...actual, timingSafeEqual: vi.fn(actual.timingSafeEqual) };
});

const { timingSafeEqual } = await import('node:crypto');
const { parseLinkToken, signLink, verifyLink } = await import('./links');

const SECRET = 'test-link-secret-that-is-at-least-32-chars';
const OTHER_SECRET = 'another-link-secret-that-is-at-least-32-chars';
const ID = '3f0c8a52-6a51-4c55-9c1e-2a7c8b1d9e10';

describe('signLink', () => {
  it('produces {id}.{base64url signature} (ADR-0006)', () => {
    const token = signLink({ kind: 'appointment', id: ID, version: 1 }, SECRET);
    expect(token).toMatch(/^3f0c8a52-6a51-4c55-9c1e-2a7c8b1d9e10\.[A-Za-z0-9_-]{43}$/);
  });

  it('is deterministic so a job can rebuild the same link later', () => {
    const a = signLink({ kind: 'appointment', id: ID, version: 3 }, SECRET);
    const b = signLink({ kind: 'appointment', id: ID, version: 3 }, SECRET);
    expect(a).toBe(b);
  });

  it('rejects an id that is not a uuid', () => {
    expect(() => signLink({ kind: 'appointment', id: 'abc', version: 1 }, SECRET)).toThrow(
      TypeError,
    );
  });

  it('refuses a short secret', () => {
    expect(() => signLink({ kind: 'appointment', id: ID, version: 1 }, 'short')).toThrow(TypeError);
  });
});

describe('verifyLink', () => {
  const token = signLink({ kind: 'appointment', id: ID, version: 2 }, SECRET);

  it('accepts a correct signature', () => {
    expect(verifyLink({ kind: 'appointment', token, version: 2 }, SECRET)).toBe(true);
  });

  it('rejects a tampered signature', () => {
    const last = token.at(-1) === 'A' ? 'B' : 'A';
    const tampered = token.slice(0, -1) + last;
    expect(verifyLink({ kind: 'appointment', token: tampered, version: 2 }, SECRET)).toBe(false);
  });

  it('rejects a non-canonical signature that decodes to the same bytes', () => {
    // 32 bytes need 43 base64url chars; the last char carries 2 unused low bits,
    // so 4 different chars decode to the same bytes. Only the canonical one is valid.
    const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const lastValue = ALPHABET.indexOf(token.at(-1)!);
    const variants = [1, 2, 3].map(
      (bits) => ALPHABET[(lastValue & ~3) | ((lastValue + bits) & 3)]!,
    );
    for (const ch of variants) {
      const variant = token.slice(0, -1) + ch;
      expect(Buffer.from(variant.split('.')[1]!, 'base64url')).toEqual(
        Buffer.from(token.split('.')[1]!, 'base64url'),
      );
      expect(verifyLink({ kind: 'appointment', token: variant, version: 2 }, SECRET)).toBe(false);
    }
  });

  it('rejects a signature made with another secret (rotation revokes all links)', () => {
    const foreign = signLink({ kind: 'appointment', id: ID, version: 2 }, OTHER_SECRET);
    expect(verifyLink({ kind: 'appointment', token: foreign, version: 2 }, SECRET)).toBe(false);
  });

  it('rejects the wrong kind (an invitation link cannot open an appointment)', () => {
    const invitation = signLink({ kind: 'invitation', id: ID, version: 2 }, SECRET);
    expect(verifyLink({ kind: 'appointment', token: invitation, version: 2 }, SECRET)).toBe(false);
  });

  it('rejects an old version (link_version bumped = link revoked)', () => {
    expect(verifyLink({ kind: 'appointment', token, version: 3 }, SECRET)).toBe(false);
  });

  it('rejects a token whose id was swapped', () => {
    const otherId = 'aaaaaaaa-6a51-4c55-9c1e-2a7c8b1d9e10';
    const swapped = `${otherId}.${token.split('.')[1]}`;
    expect(verifyLink({ kind: 'appointment', token: swapped, version: 2 }, SECRET)).toBe(false);
  });

  it.each([
    '',
    'no-dot',
    `${ID}.`,
    '.sig',
    `${ID}.abc.def`,
    `${ID}.short`,
    `not-uuid.${'A'.repeat(43)}`,
    `${ID}.${'*'.repeat(43)}`,
  ])('rejects malformed token %j without throwing', (bad) => {
    expect(verifyLink({ kind: 'appointment', token: bad, version: 2 }, SECRET)).toBe(false);
  });

  it('compares signatures with crypto.timingSafeEqual', () => {
    vi.mocked(timingSafeEqual).mockClear();
    expect(verifyLink({ kind: 'appointment', token, version: 2 }, SECRET)).toBe(true);
    expect(timingSafeEqual).toHaveBeenCalledTimes(1);

    vi.mocked(timingSafeEqual).mockClear();
    expect(verifyLink({ kind: 'appointment', token, version: 9 }, SECRET)).toBe(false);
    expect(timingSafeEqual).toHaveBeenCalledTimes(1);
  });
});

describe('parseLinkToken', () => {
  it('returns the id so the caller can load the row (and its version) first', () => {
    const token = signLink({ kind: 'invitation', id: ID, version: 'x' }, SECRET);
    expect(parseLinkToken(token)).toEqual({ id: ID, signature: token.split('.')[1] });
  });

  it('lowercases the uuid part', () => {
    const token = signLink({ kind: 'invitation', id: ID, version: 'x' }, SECRET);
    const [id, sig] = token.split('.');
    expect(parseLinkToken(`${id!.toUpperCase()}.${sig}`)?.id).toBe(ID);
  });

  it('returns null for a malformed token', () => {
    expect(parseLinkToken('garbage')).toBeNull();
  });
});
