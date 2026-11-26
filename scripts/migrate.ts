/**
 * pnpm db:migrate - apply pending migrations as the table owner, then sync the app_rw password.
 * Safe to run repeatedly.
 */
import { parseDbEnv } from '@/lib/env';
import { runMigrations } from '@/server/db/migrate';
import { loadDotEnv } from './load-env';

loadDotEnv();

try {
  const env = parseDbEnv(process.env);
  await runMigrations({ systemUrl: env.DATABASE_SYSTEM_URL, appUrl: env.DATABASE_URL });
  console.log('Migrations applied.');
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
