import { integer, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * Fixed-window rate limit counters. SYS only (no grant to app_rw) and UNLOGGED (migration 0002):
 * losing counters on a crash is acceptable.
 * Key examples: `login:{ip}:{email}`, `book:{ip}:{slug}`.
 */
export const rateLimits = pgTable(
  'rate_limits',
  {
    key: text('key').notNull(),
    windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
    count: integer('count').notNull().default(1),
  },
  (t) => [primaryKey({ name: 'rate_limits_pkey', columns: [t.key, t.windowStart] })],
);
