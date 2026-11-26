/**
 * pnpm seed - demo shops and accounts (see README.md). Idempotent: safe to run repeatedly; it
 * resets the demo accounts' names, roles and passwords. Run `pnpm db:migrate` (or db:reset) first.
 */
import { parseDbEnv } from '@/lib/env';
import { createDatabase } from '@/server/db/connection';
import { DEMO_ACCOUNTS, DEMO_SHOPS, seedDemo } from '@/server/db/seed';
import { loadDotEnv } from './load-env';

loadDotEnv();

try {
  const env = parseDbEnv(process.env);
  const handle = createDatabase(env.DATABASE_SYSTEM_URL, { max: 1 });
  try {
    await seedDemo(handle.db);
  } finally {
    await handle.close();
  }
  console.log(`Seeded ${DEMO_SHOPS.length} shops:`);
  for (const shop of DEMO_SHOPS) console.log(`  /${shop.slug}  ${shop.name}  (${shop.timezone})`);
  console.log('Demo logins (passwords in README.md):');
  for (const account of DEMO_ACCOUNTS) {
    console.log(`  ${account.email}  ${account.role}  /app/${account.shopSlug}`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
