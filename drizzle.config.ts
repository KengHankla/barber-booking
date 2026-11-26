import { existsSync } from 'node:fs';
import { defineConfig } from 'drizzle-kit';

if (existsSync('.env')) process.loadEnvFile('.env');

/**
 * drizzle-kit is used for `generate` only (TS schema -> SQL). Migrations are applied by
 * `pnpm db:migrate` (scripts/migrate.ts), never by `drizzle-kit push`.
 * RLS, grants, roles and constraints Drizzle cannot express live in custom SQL migrations:
 *   pnpm drizzle-kit generate --custom --name=<name>
 */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/server/db/schema/index.ts',
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_SYSTEM_URL ?? '' },
  strict: true,
  verbose: true,
});
