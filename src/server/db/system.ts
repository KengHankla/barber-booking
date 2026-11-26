import { getEnv } from '@/lib/env';
import { sharedDatabase, type Database } from './connection';

/**
 * SYSTEM client: connects as the table-owner role and therefore BYPASSES RLS.
 *
 * Only for work that has no tenant context yet (docs/architecture.md section 5): login lookup,
 * slug -> tenant resolution, membership checks, invitation acceptance, webhooks, the worker
 * scanning across tenants, and rate limits. Import is restricted by ESLint to an allowlist.
 * Once a tenantId is known, switch to `withTenant` for business data.
 */
export function getSystemDb(): Database {
  return sharedDatabase('system', getEnv().DATABASE_SYSTEM_URL);
}
