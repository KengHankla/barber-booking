import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { isPgError, PG_ERROR } from '@/server/db/errors';
import { runMigrations } from '@/server/db/migrate';
import { connectApp, connectSystem, dbEnv } from './helpers';

/** T1.3: roles, extensions, both clients, idempotent migrations. */
const app = connectApp();
const system = connectSystem();

afterAll(async () => {
  await Promise.all([app.close(), system.close()]);
});

const one = async <T>(db: typeof app.db, query: ReturnType<typeof sql>) =>
  (await db.execute(query))[0] as T;

describe('DB foundation (T1.3)', () => {
  it('connects with both clients as the expected roles', async () => {
    const appUser = await one<{ u: string }>(app.db, sql`select current_user as u`);
    const sysUser = await one<{ u: string }>(system.db, sql`select current_user as u`);
    expect(appUser.u).toBe('app_rw');
    expect(sysUser.u).not.toBe('app_rw');
  });

  it('app_rw is not superuser, does not bypass RLS and owns no table', async () => {
    const role = await one<{ rolsuper: boolean; rolbypassrls: boolean }>(
      system.db,
      sql`select rolsuper, rolbypassrls from pg_roles where rolname = 'app_rw'`,
    );
    expect(role).toEqual({ rolsuper: false, rolbypassrls: false });

    const owned = await one<{ n: number }>(
      system.db,
      sql`select count(*)::int as n from pg_tables where schemaname = 'public' and tableowner = 'app_rw'`,
    );
    expect(owned.n).toBe(0);
  });

  it('has the required extensions', async () => {
    const rows = await system.db.execute<{ extname: string }>(
      sql`select extname from pg_extension where extname in ('btree_gist', 'citext') order by extname`,
    );
    expect(rows.map((r) => r.extname)).toEqual(['btree_gist', 'citext']);
  });

  it('migrations are idempotent (second run is a no-op)', async () => {
    const env = dbEnv();
    await runMigrations({ systemUrl: env.DATABASE_SYSTEM_URL, appUrl: env.DATABASE_URL });
    await runMigrations({ systemUrl: env.DATABASE_SYSTEM_URL, appUrl: env.DATABASE_URL });
    const appUser = await one<{ u: string }>(app.db, sql`select current_user as u`);
    expect(appUser.u).toBe('app_rw');
  });

  it('app_rw cannot touch SYS tables (rate_limits)', async () => {
    const error = await app.db.execute(sql`select * from rate_limits`).catch((e: unknown) => e);
    expect(isPgError(error, PG_ERROR.INSUFFICIENT_PRIVILEGE)).toBe(true);
  });
});
