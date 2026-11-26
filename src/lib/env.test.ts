import { describe, expect, it } from 'vitest';
import { EnvError, parseEnv } from './env';

const valid = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://app_rw:pw@localhost:5432/barber',
  DATABASE_SYSTEM_URL: 'postgresql://postgres:pw@localhost:5432/barber',
  AUTH_SECRET: 'a'.repeat(32),
  LINK_SECRET: 'b'.repeat(32),
};

describe('parseEnv', () => {
  it('parses a valid environment', () => {
    const env = parseEnv(valid);
    expect(env.DATABASE_URL).toBe(valid.DATABASE_URL);
    expect(env.NODE_ENV).toBe('test');
  });

  it('defaults NODE_ENV to development', () => {
    const { NODE_ENV: _omit, ...rest } = valid;
    expect(parseEnv(rest).NODE_ENV).toBe('development');
  });

  it('names every missing variable', () => {
    const { DATABASE_URL: _a, LINK_SECRET: _b, ...rest } = valid;
    expect(() => parseEnv(rest)).toThrow(EnvError);
    expect(() => parseEnv(rest)).toThrow(/DATABASE_URL: is required/);
    expect(() => parseEnv(rest)).toThrow(/LINK_SECRET: is required/);
  });

  it('accepts an optional LOG_LEVEL and rejects unknown levels', () => {
    expect(parseEnv(valid).LOG_LEVEL).toBeUndefined();
    expect(parseEnv({ ...valid, LOG_LEVEL: 'debug' }).LOG_LEVEL).toBe('debug');
    expect(() => parseEnv({ ...valid, LOG_LEVEL: 'loud' })).toThrow(/LOG_LEVEL/);
  });

  it('accepts an optional NEXTAUTH_URL that must be an http(s) URL', () => {
    expect(parseEnv(valid).NEXTAUTH_URL).toBeUndefined();
    expect(parseEnv({ ...valid, NEXTAUTH_URL: 'https://demo.example' }).NEXTAUTH_URL).toBe(
      'https://demo.example',
    );
    expect(() => parseEnv({ ...valid, NEXTAUTH_URL: 'not a url' })).toThrow(/NEXTAUTH_URL/);
  });

  it('TRUST_PROXY defaults to "none" and accepts only none | vercel | hops:1-10', () => {
    expect(parseEnv(valid).TRUST_PROXY).toBe('none');
    for (const ok of ['none', 'vercel', 'hops:1', 'hops:10']) {
      expect(parseEnv({ ...valid, TRUST_PROXY: ok }).TRUST_PROXY).toBe(ok);
    }
    for (const bad of ['true', 'hops:0', 'hops:11', 'x-forwarded-for']) {
      expect(() => parseEnv({ ...valid, TRUST_PROXY: bad })).toThrow(/TRUST_PROXY/);
    }
  });

  it('rejects non-postgres URLs and short secrets without echoing the values', () => {
    const badUrl = 'mysql://user:topsecretpw@localhost/db';
    const shortSecret = 'short-secret-value';
    let message = '';
    try {
      parseEnv({ ...valid, DATABASE_URL: badUrl, AUTH_SECRET: shortSecret });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/DATABASE_URL: must be a postgres:\/\/ connection URL/);
    expect(message).toMatch(/AUTH_SECRET: must be at least 32 characters/);
    expect(message).not.toContain('topsecretpw');
    expect(message).not.toContain(shortSecret);
  });
});
