import { describe, expect, it, vi } from 'vitest';
import type { Database } from './connection';
import { runWithTenant } from './tenant';

describe('runWithTenant (no DB)', () => {
  it.each(['', 'not-a-uuid', "x'; select 1; --", '00000000-0000-0000-0000-00000000000g'])(
    'rejects tenantId %j before opening a transaction',
    async (tenantId) => {
      const transaction = vi.fn();
      const db = { transaction } as unknown as Database;
      await expect(runWithTenant(db, { tenantId }, async () => 1)).rejects.toThrow(TypeError);
      expect(transaction).not.toHaveBeenCalled();
    },
  );

  it('sets app.tenant_id inside the transaction before running fn', async () => {
    const calls: string[] = [];
    const tx = { execute: vi.fn(async () => calls.push('set_config')) };
    const db = {
      transaction: async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx),
    } as unknown as Database;

    const result = await runWithTenant(
      db,
      { tenantId: '3f0c8a52-6a51-4c55-9c1e-2a7c8b1d9e10' },
      async () => {
        calls.push('fn');
        return 'ok';
      },
    );

    expect(result).toBe('ok');
    expect(calls).toEqual(['set_config', 'fn']);
  });
});
