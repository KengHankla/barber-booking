import { parseDbEnv } from '../../src/lib/env';
import { runMigrations } from '../../src/server/db/migrate';

/**
 * Integration tests need a real PostgreSQL 16 reachable via DATABASE_URL (role app_rw) and
 * DATABASE_SYSTEM_URL (table owner). Locally: `docker compose up -d`, or any Postgres 16 (native
 * install or cloud) with btree_gist and citext available; point both URLs at it in .env.
 * Migrations are applied here, so tests always run on the current schema.
 */
export default async function setup(): Promise<void> {
  const env = parseDbEnv(process.env);
  try {
    await runMigrations({ systemUrl: env.DATABASE_SYSTEM_URL, appUrl: env.DATABASE_URL });
  } catch (error) {
    const host = new URL(env.DATABASE_SYSTEM_URL).host;
    throw new Error(
      `Integration setup failed against ${host}. Is PostgreSQL 16 running (docker compose up -d)?`,
      { cause: error },
    );
  }
}
