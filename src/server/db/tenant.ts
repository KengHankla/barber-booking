import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { TenantContext } from '@/server/modules/_shared/context';
import { getAppDb } from './client';
import type { Database } from './connection';

/** Transaction handle bound to one tenant. Pass it to queries; never keep it after `fn` returns. */
export type TenantTx = Parameters<Parameters<Database['transaction']>[0]>[0];

const tenantIdSchema = z.uuid();

/**
 * The only way services reach business data (ADR-0003). Opens a transaction on the `app_rw`
 * connection, sets `app.tenant_id` transaction-locally (`set_config(..., true)`, safe with pools
 * and transaction-mode pgbouncer), then runs `fn(tx)`. RLS limits every statement in `fn` to this
 * tenant. If `fn` throws, the transaction rolls back and the error propagates unchanged.
 *
 * Do not nest: calling withTenant inside `fn` opens a second transaction on another connection.
 * Use `tx.transaction(...)` (savepoint) for sub-transactions instead.
 */
export function withTenant<T>(
  ctx: Pick<TenantContext, 'tenantId'>,
  fn: (tx: TenantTx) => Promise<T>,
): Promise<T> {
  return runWithTenant(getAppDb(), ctx, fn);
}

/** Same as `withTenant` on an explicit database handle (tests). */
export async function runWithTenant<T>(
  db: Database,
  ctx: Pick<TenantContext, 'tenantId'>,
  fn: (tx: TenantTx) => Promise<T>,
): Promise<T> {
  const parsed = tenantIdSchema.safeParse(ctx.tenantId);
  if (!parsed.success) {
    throw new TypeError('withTenant: ctx.tenantId must be a UUID');
  }
  const tenantId = parsed.data;
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`);
    return fn(tx);
  });
}
