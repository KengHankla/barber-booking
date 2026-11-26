import { describe, expect, it } from 'vitest';
import { appCredentials, quoteLiteral } from './migrate';

describe('appCredentials', () => {
  it('extracts and decodes the app_rw password', () => {
    expect(appCredentials('postgres://app_rw:p%40ss%27word-123@localhost/db')).toEqual({
      user: 'app_rw',
      password: "p@ss'word-123",
    });
  });

  it('rejects a URL that does not connect as app_rw', () => {
    expect(() => appCredentials('postgres://postgres:longenoughpw@localhost/db')).toThrow(
      /must connect as role "app_rw"/,
    );
  });

  it('rejects a short or missing password', () => {
    expect(() => appCredentials('postgres://app_rw@localhost/db')).toThrow(/at least 12/);
  });
});

describe('quoteLiteral', () => {
  it('doubles single quotes', () => {
    expect(quoteLiteral("a'b''c")).toBe("'a''b''''c'");
  });

  it('rejects NUL bytes', () => {
    expect(() => quoteLiteral('a\0b')).toThrow();
  });
});
