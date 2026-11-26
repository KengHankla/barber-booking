import { customType, timestamp, uuid } from 'drizzle-orm/pg-core';

/** Case-insensitive text (extension `citext`, migration 0000). Used for email and slug. */
export const citext = customType<{ data: string }>({
  dataType() {
    return 'citext';
  },
});

export const id = () => uuid('id').primaryKey().defaultRandom();

export const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/** Roles of a membership/invitation. Stored as text + CHECK (schema.md section 1). */
export const MEMBER_ROLES = ['owner', 'staff'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];
