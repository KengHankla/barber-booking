import { isIP } from 'node:net';
import { getEnv } from '@/lib/env';

/**
 * Client IP for rate limiting. Which header can be trusted depends on the deployment, so it is
 * configured with `TRUST_PROXY` (ADR-0006):
 *
 * - `none` (default): trust no header. Clients can set any X-Forwarded-For themselves, so the
 *   safe default is "IP unknown"; IP-only limits are then skipped and IP+email limits use a
 *   shared "unknown" IP (still per account).
 * - `vercel`: `x-vercel-forwarded-for`, then `x-real-ip`; Vercel overwrites both.
 * - `hops:N`: the Nth address from the right of X-Forwarded-For, i.e. the one appended by the
 *   outermost of N trusted proxies (nginx `proxy_add_x_forwarded_for` style). Anything a client
 *   prepends is to the left and is ignored.
 */

export type TrustProxy = { kind: 'none' } | { kind: 'vercel' } | { kind: 'hops'; hops: number };

export const UNKNOWN_IP = 'unknown';
export const TRUST_PROXY_PATTERN = /^(none|vercel|hops:([1-9]|10))$/;

export function parseTrustProxy(value: string): TrustProxy | null {
  if (!TRUST_PROXY_PATTERN.test(value)) return null;
  if (value === 'none' || value === 'vercel') return { kind: value };
  return { kind: 'hops', hops: Number(value.slice('hops:'.length)) };
}

export function configuredTrustProxy(): TrustProxy {
  return parseTrustProxy(getEnv().TRUST_PROXY) ?? { kind: 'none' };
}

type HeaderBag = Headers | Record<string, string | string[] | undefined>;

function header(headers: HeaderBag, name: string): string | undefined {
  if (headers instanceof Headers) return headers.get(name) ?? undefined;
  const value = headers[name];
  return Array.isArray(value) ? value.join(',') : value;
}

const valid = (value: string | undefined): string | undefined => {
  const ip = value?.trim();
  return ip && isIP(ip) ? ip : undefined;
};

export function clientIp(headers: HeaderBag, mode: TrustProxy = configuredTrustProxy()): string {
  switch (mode.kind) {
    case 'vercel':
      return (
        valid(header(headers, 'x-vercel-forwarded-for')?.split(',')[0]) ??
        valid(header(headers, 'x-real-ip')) ??
        UNKNOWN_IP
      );
    case 'hops': {
      const hops = (header(headers, 'x-forwarded-for') ?? '').split(',');
      if (!header(headers, 'x-forwarded-for') || hops.length < mode.hops) return UNKNOWN_IP;
      return valid(hops[hops.length - mode.hops]) ?? UNKNOWN_IP;
    }
    default:
      return UNKNOWN_IP;
  }
}
