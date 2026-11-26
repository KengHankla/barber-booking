import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { userIdFromSession } from './callbacks';
import { getAuthOptions } from './config';

/** Session helpers for Server Components, Server Actions and Route Handlers. */

/** Logged-in user id, or null. Validates the JWT only; membership is checked per tenant. */
export async function getSessionUserId(): Promise<string | null> {
  return userIdFromSession(await getServerSession(getAuthOptions()));
}

/** Logged-in user id, or redirect to /login (with a same-origin callback path). */
export async function requireSessionUserId(callbackPath?: string): Promise<string> {
  const userId = await getSessionUserId();
  if (!userId) {
    redirect(callbackPath ? `/login?callbackUrl=${encodeURIComponent(callbackPath)}` : '/login');
  }
  return userId;
}
