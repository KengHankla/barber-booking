import { createHmac, timingSafeEqual } from 'node:crypto';
import { getEnv } from '@/lib/env';

/**
 * Signed links for customers and invitations (ADR-0006).
 *
 * Token = `{id}.{signature}`, signature = base64url(HMAC-SHA256(LINK_SECRET, kind|id|version)).
 * Nothing is stored: the link can be rebuilt by a job from the row. Revoke one link by changing
 * its version (appointments.link_version, invitation state); revoke all by rotating LINK_SECRET.
 * A valid signature only proves the link was issued; used/expired/revoked is checked in the DB.
 *
 * Verify flow: `parseLinkToken(token)` -> load the row by id -> `verifyLink({ kind, token,
 * version: row.version })`.
 */

export type LinkKind = 'appointment' | 'invitation';

export interface LinkPayload {
  kind: LinkKind;
  /** Random uuid of the row. */
  id: string;
  /** Current version of the row; any change invalidates earlier links. */
  version: string | number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SIGNATURE = /^[A-Za-z0-9_-]{43}$/; // 32 bytes, base64url without padding
const MIN_SECRET_LENGTH = 32;

function hmac(payload: LinkPayload, secret: string): Buffer {
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new TypeError(`LINK_SECRET must be at least ${MIN_SECRET_LENGTH} characters`);
  }
  // Newline separators: kind and uuid cannot contain one, so the message is unambiguous.
  return createHmac('sha256', secret)
    .update(`${payload.kind}\n${payload.id}\n${String(payload.version)}`)
    .digest();
}

export function signLink(payload: LinkPayload, secret: string = getEnv().LINK_SECRET): string {
  const id = payload.id.toLowerCase();
  if (!UUID.test(id)) throw new TypeError('signLink: id must be a uuid');
  return `${id}.${hmac({ ...payload, id }, secret).toString('base64url')}`;
}

/** Splits a token. Returns null when it is not `{uuid}.{43 base64url chars}`. */
export function parseLinkToken(token: string): { id: string; signature: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const id = parts[0]!.toLowerCase();
  const signature = parts[1]!;
  if (!UUID.test(id) || !SIGNATURE.test(signature)) return null;
  return { id, signature };
}

/** True only if the token was signed for this kind, id and version. Never throws on bad input. */
export function verifyLink(
  input: { kind: LinkKind; token: string; version: string | number },
  secret: string = getEnv().LINK_SECRET,
): boolean {
  const parsed = parseLinkToken(input.token);
  if (!parsed) return false;
  const expected = hmac({ kind: input.kind, id: parsed.id, version: input.version }, secret);
  // Compare the encoded strings, not decoded bytes: the last base64url char has
  // 2 unused bits, so decoding would accept 4 spellings of one signature.
  const given = Buffer.from(parsed.signature, 'utf8');
  const wanted = Buffer.from(expected.toString('base64url'), 'utf8');
  // Length is public (fixed by the format) so this early return leaks nothing.
  if (given.length !== wanted.length) return false;
  return timingSafeEqual(given, wanted);
}
