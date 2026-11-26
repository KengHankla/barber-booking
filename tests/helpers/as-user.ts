/**
 * Fake session for tests that call Server Actions directly. Use with:
 *
 *   vi.mock('@/server/auth/session', async () => (await import('../../helpers/as-user')).sessionMock);
 *
 * then `asUser(id)` / `asAnonymous()` (or `runAs(id, fn)`) before invoking an action.
 */

let currentUserId: string | null = null;

export function asUser(userId: string): void {
  currentUserId = userId;
}

export function asAnonymous(): void {
  currentUserId = null;
}

export async function runAs<T>(userId: string | null, fn: () => Promise<T>): Promise<T> {
  const previous = currentUserId;
  currentUserId = userId;
  try {
    return await fn();
  } finally {
    currentUserId = previous;
  }
}

/** Replacement for the exports of `@/server/auth/session`. */
export const sessionMock = {
  getSessionUserId: async () => currentUserId,
  requireSessionUserId: async () => {
    if (!currentUserId) throw new Error('as-user: no user set (would redirect to /login)');
    return currentUserId;
  },
};
