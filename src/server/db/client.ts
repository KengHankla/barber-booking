import { getEnv } from '@/lib/env';
import { sharedDatabase, type Database } from './connection';

/**
 * Application connection as role `app_rw` (NOBYPASSRLS). RLS applies to every query.
 *
 * Do not query this directly from services: without `app.tenant_id` set, RLS returns 0 rows.
 * Use `withTenant(ctx, fn)` from `./tenant`, which is the only supported entry point.
 */
export function getAppDb(): Database {
  return sharedDatabase('app', getEnv().DATABASE_URL);
}
