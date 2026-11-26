import { pgTable, text, unique } from 'drizzle-orm/pg-core';
import { citext, id, timestamps } from './_columns';

/**
 * Login accounts (Owner/Staff). No tenant_id: one user can belong to many shops.
 * `app_rw` may read only (id, email, name) of members of the current tenant; `password_hash`
 * is reachable only through the system client (migration 0002).
 *
 * Because of the column grant, never `select()` all columns of `users` inside `withTenant`:
 * list the columns explicitly (see `safeUserColumns`).
 */
export const users = pgTable(
  'users',
  {
    id: id(),
    email: citext('email').notNull(),
    name: text('name').notNull(),
    /** argon2id hash (ADR-0006). */
    passwordHash: text('password_hash').notNull(),
    ...timestamps,
  },
  (t) => [unique('users_email_key').on(t.email)],
);

/** Columns `app_rw` is allowed to read. Use as `tx.select(safeUserColumns).from(users)`. */
export const safeUserColumns = {
  id: users.id,
  email: users.email,
  name: users.name,
};

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
