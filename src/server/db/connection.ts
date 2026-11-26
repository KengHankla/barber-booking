import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export type Database = PostgresJsDatabase<typeof schema>;

export interface DatabaseHandle {
  db: Database;
  /** Close the pool (scripts/tests). The app keeps its pools for the process lifetime. */
  close: () => Promise<void>;
}

export interface ConnectionOptions {
  /** Pool size. Default 10. */
  max?: number;
}

export function createDatabase(url: string, options: ConnectionOptions = {}): DatabaseHandle {
  const client = postgres(url, {
    max: options.max ?? 10,
    onnotice: () => {},
  });
  return {
    db: drizzle(client, { schema }),
    close: () => client.end({ timeout: 5 }),
  };
}

/**
 * One pool per URL per process. Stored on globalThis so Next.js dev hot reload does not open a
 * new pool on every edit.
 */
const globalPools = globalThis as unknown as { __dbPools?: Map<string, DatabaseHandle> };

export function sharedDatabase(name: 'app' | 'system', url: string): Database {
  const pools = (globalPools.__dbPools ??= new Map());
  let handle = pools.get(name);
  if (!handle) {
    handle = createDatabase(url);
    pools.set(name, handle);
  }
  return handle.db;
}
