/**
 * pnpm db:reset - DROP all data (schemas public + drizzle) and re-run every migration.
 * Local only: refuses when NODE_ENV=production or the host is not localhost, unless --force.
 * Role app_rw is cluster-wide and is kept; migration 0000 handles that.
 */
import { sql } from 'drizzle-orm';
import { parseDbEnv } from '@/lib/env';
import { createDatabase } from '@/server/db/connection';
import { runMigrations } from '@/server/db/migrate';
import { loadDotEnv } from './load-env';

loadDotEnv();

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

try {
  const env = parseDbEnv(process.env);
  const host = new URL(env.DATABASE_SYSTEM_URL).hostname;
  const force = process.argv.includes('--force');
  if (!force && (env.NODE_ENV === 'production' || !LOCAL_HOSTS.has(host))) {
    throw new Error(
      `Refusing to reset database on host "${host}" (NODE_ENV=${env.NODE_ENV}). Use --force if you really mean it.`,
    );
  }

  const handle = createDatabase(env.DATABASE_SYSTEM_URL, { max: 1 });
  try {
    await handle.db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
    await handle.db.execute(sql`DROP SCHEMA IF EXISTS public CASCADE`);
    await handle.db.execute(sql`CREATE SCHEMA public`);
  } finally {
    await handle.close();
  }

  await runMigrations({ systemUrl: env.DATABASE_SYSTEM_URL, appUrl: env.DATABASE_URL });
  console.log('Database reset and migrated.');
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
