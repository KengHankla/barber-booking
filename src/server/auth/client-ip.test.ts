import { describe, expect, it } from 'vitest';
import { clientIp, parseTrustProxy, UNKNOWN_IP } from './client-ip';

const spoofed = { 'x-forwarded-for': '6.6.6.6, 203.0.113.5, 10.0.0.2', 'x-real-ip': '6.6.6.7' };

describe('parseTrustProxy', () => {
  it.each([
    ['none', { kind: 'none' }],
    ['vercel', { kind: 'vercel' }],
    ['hops:1', { kind: 'hops', hops: 1 }],
    ['hops:3', { kind: 'hops', hops: 3 }],
  ])('%s', (value, expected) => {
    expect(parseTrustProxy(value)).toEqual(expected);
  });

  it.each(['', 'true', 'hops:0', 'hops:-1', 'hops:11', 'hops:x', 'VERCEL'])(
    'rejects %j',
    (value) => {
      expect(parseTrustProxy(value)).toBeNull();
    },
  );
});

describe('clientIp', () => {
  it('none (default): trusts no header at all', () => {
    expect(clientIp(spoofed, { kind: 'none' })).toBe(UNKNOWN_IP);
    expect(clientIp(new Headers({ 'x-vercel-forwarded-for': '1.2.3.4' }), { kind: 'none' })).toBe(
      UNKNOWN_IP,
    );
  });

  it('vercel: uses the headers the platform overwrites, never X-Forwarded-For', () => {
    expect(
      clientIp(
        new Headers({ 'x-vercel-forwarded-for': '198.51.100.8', 'x-forwarded-for': '6.6.6.6' }),
        { kind: 'vercel' },
      ),
    ).toBe('198.51.100.8');
    expect(
      clientIp({ 'x-real-ip': '198.51.100.9', 'x-forwarded-for': '6.6.6.6' }, { kind: 'vercel' }),
    ).toBe('198.51.100.9');
    expect(clientIp({ 'x-forwarded-for': '6.6.6.6' }, { kind: 'vercel' })).toBe(UNKNOWN_IP);
  });

  it('hops:N: takes the Nth address from the right (added by trusted proxies)', () => {
    expect(clientIp(spoofed, { kind: 'hops', hops: 1 })).toBe('10.0.0.2');
    expect(clientIp(spoofed, { kind: 'hops', hops: 2 })).toBe('203.0.113.5');
    // a client-supplied prefix cannot move the chosen hop
    expect(
      clientIp(
        { 'x-forwarded-for': '1.1.1.1, 2.2.2.2, 203.0.113.5, 10.0.0.2' },
        { kind: 'hops', hops: 2 },
      ),
    ).toBe('203.0.113.5');
  });

  it('hops:N with fewer addresses than N, or no header -> unknown', () => {
    expect(clientIp({ 'x-forwarded-for': '10.0.0.2' }, { kind: 'hops', hops: 2 })).toBe(UNKNOWN_IP);
    expect(clientIp({}, { kind: 'hops', hops: 1 })).toBe(UNKNOWN_IP);
  });

  it('ignores garbage values', () => {
    expect(clientIp({ 'x-real-ip': 'not an ip<script>' }, { kind: 'vercel' })).toBe(UNKNOWN_IP);
    expect(clientIp({ 'x-forwarded-for': 'a, b' }, { kind: 'hops', hops: 1 })).toBe(UNKNOWN_IP);
    expect(clientIp({ 'x-real-ip': '2001:db8::1' }, { kind: 'vercel' })).toBe('2001:db8::1');
  });
});
