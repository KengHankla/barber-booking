import { z } from 'zod';

/**
 * Auth.js callbacks, kept pure for unit tests. The JWT and the session carry only the user id
 * (ADR-0006); role and membership are loaded from the DB on every request.
 */

interface TokenLike {
  sub?: string;
  [key: string]: unknown;
}

export function jwtCallback({ token, user }: { token: TokenLike; user?: { id: string } }) {
  const sub = user?.id ?? token.sub;
  return sub ? { sub } : {};
}

export function sessionCallback({
  session,
  token,
}: {
  session: { expires: string };
  token: TokenLike;
}) {
  return { expires: session.expires, user: { id: token.sub } };
}

const sessionShape = z.object({ user: z.object({ id: z.uuid() }) });

/** User id of a session object, or null if absent/malformed. */
export function userIdFromSession(session: unknown): string | null {
  const parsed = sessionShape.safeParse(session);
  return parsed.success ? parsed.data.user.id : null;
}
