import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDatabase, type Database } from './connection';

export const APP_ROLE = 'app_rw';

export interface MigrateOptions {
  /** Table-owner URL (DATABASE_SYSTEM_URL). Migrations run as this role. */
  systemUrl: string;
  /** App URL (DATABASE_URL). Its password becomes the password of role app_rw. */
  appUrl: string;
  migrationsFolder?: string;
}

/**
 * Applies pending migrations from ./drizzle (tracked in drizzle.__drizzle_migrations, so running
 * twice is a no-op) and then syncs the app_rw password from DATABASE_URL. The password is never
 * stored in a migration file.
 */
export async function runMigrations({
  systemUrl,
  appUrl,
  migrationsFolder = 'drizzle',
}: MigrateOptions): Promise<void> {
  const { user, password } = appCredentials(appUrl);
  const handle = createDatabase(systemUrl, { max: 1 });
  try {
    await migrate(handle.db, { migrationsFolder });
    await setRolePassword(handle.db, user, password);
  } finally {
    await handle.close();
  }
}

export function appCredentials(appUrl: string): { user: string; password: string } {
  const url = new URL(appUrl);
  const user = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  if (user !== APP_ROLE) {
    throw new Error(`DATABASE_URL must connect as role "${APP_ROLE}" (got "${user}").`);
  }
  if (password.length < 12) {
    throw new Error('DATABASE_URL password for app_rw must be at least 12 characters.');
  }
  return { user, password };
}

/** Escapes a value as a SQL string literal (standard_conforming_strings = on, PG default). */
export function quoteLiteral(value: string): string {
  if (value.includes('\0')) throw new Error('NUL byte is not allowed in a SQL literal');
  return `'${value.replaceAll("'", "''")}'`;
}

async function setRolePassword(db: Database, role: string, password: string): Promise<void> {
  // ALTER ROLE does not accept bind parameters, hence the literal. Role name is the fixed APP_ROLE.
  await db.execute(sql.raw(`ALTER ROLE ${role} WITH PASSWORD ${quoteLiteral(password)}`));
}
