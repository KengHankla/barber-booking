import { describe, expect, it } from 'vitest';
import { jwtCallback, sessionCallback, userIdFromSession } from './callbacks';

const USER_ID = '3f0c8a52-6a51-4c55-9c1e-2a7c8b1d9e10';

describe('jwtCallback', () => {
  it('keeps only the user id (sub) in the token (ADR-0006)', () => {
    const token = jwtCallback({
      token: { sub: USER_ID, name: 'n', email: 'e@x.test', picture: 'p' },
      user: { id: USER_ID },
    });
    expect(token).toEqual({ sub: USER_ID });
  });

  it('keeps sub on later requests (no user object)', () => {
    expect(jwtCallback({ token: { sub: USER_ID, email: 'leak@x.test' } })).toEqual({
      sub: USER_ID,
    });
  });
});

describe('sessionCallback', () => {
  it('exposes only user.id', () => {
    const incoming = {
      expires: '2026-12-01T00:00:00.000Z',
      user: { name: 'n', email: 'e@x.test' },
    };
    const session = sessionCallback({ session: incoming, token: { sub: USER_ID } });
    expect(session).toEqual({ expires: '2026-12-01T00:00:00.000Z', user: { id: USER_ID } });
  });
});

describe('userIdFromSession', () => {
  it('returns the id of a well-formed session, else null', () => {
    expect(userIdFromSession({ user: { id: USER_ID } })).toBe(USER_ID);
    expect(userIdFromSession(null)).toBeNull();
    expect(userIdFromSession({ user: {} })).toBeNull();
    expect(userIdFromSession({ user: { id: 'not-a-uuid' } })).toBeNull();
  });
});
