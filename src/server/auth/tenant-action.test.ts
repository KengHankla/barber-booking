import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AppError } from '@/lib/errors';
import { ActionRegistry, createTenantActionFactory } from './tenant-action';
import type { ResolvedTenantContext } from './tenant-context';

const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TENANT = '11111111-1111-4111-8111-111111111111';

const ctxFor = (role: 'owner' | 'staff', staffId: string | null = null): ResolvedTenantContext => ({
  tenantId: TENANT,
  userId: USER,
  role,
  staffId,
  userName: 'Somchai',
  tenant: { id: TENANT, slug: 'shop-a', name: 'Shop A', timezone: 'Asia/Bangkok' },
});

function setup(opts: { userId?: string | null; ctx?: ResolvedTenantContext | null } = {}) {
  const registry = new ActionRegistry();
  const getUserId = vi.fn(async () => (opts.userId === undefined ? USER : opts.userId));
  const resolveContext = vi.fn(async () => (opts.ctx === undefined ? ctxFor('owner') : opts.ctx));
  const tenantAction = createTenantActionFactory({ getUserId, resolveContext, registry });
  const handler = vi.fn(async (_ctx: ResolvedTenantContext, input: { name: string }) => ({
    hello: input.name,
  }));
  const action = tenantAction(
    {
      name: 'catalog.rename',
      permission: 'catalog.manage',
      input: z.object({ name: z.string().min(1, 'ต้องมีชื่อ') }),
    },
    handler,
  );
  return { registry, getUserId, resolveContext, handler, action, tenantAction };
}

describe('tenantAction', () => {
  it('runs the handler with the DB context and parsed input', async () => {
    const { action, handler, resolveContext } = setup();
    expect(await action('shop-a', { name: 'x' })).toEqual({ ok: true, data: { hello: 'x' } });
    expect(resolveContext).toHaveBeenCalledWith(USER, 'shop-a');
    expect(handler).toHaveBeenCalledWith(ctxFor('owner'), { name: 'x' });
  });

  it('not logged in -> UNAUTHORIZED (401), nothing else runs', async () => {
    const { action, handler, resolveContext } = setup({ userId: null });
    expect(await action('shop-a', { name: 'x' })).toMatchObject({
      ok: false,
      status: 401,
      error: { code: 'UNAUTHORIZED' },
    });
    expect(resolveContext).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
  });

  it('not a member of the shop (or other tenant) -> NOT_FOUND (404)', async () => {
    const { action, handler } = setup({ ctx: null });
    expect(await action('shop-b', { name: 'x' })).toMatchObject({
      ok: false,
      status: 404,
      error: { code: 'NOT_FOUND' },
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it('role without the permission -> FORBIDDEN (403), checked before input validation', async () => {
    const { action, handler } = setup({
      ctx: ctxFor('staff', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
    });
    expect(await action('shop-a', { name: '' })).toMatchObject({
      ok: false,
      status: 403,
      error: { code: 'FORBIDDEN' },
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it('invalid input -> VALIDATION (422) with field messages', async () => {
    const { action, handler } = setup();
    expect(await action('shop-a', { name: '' })).toEqual({
      ok: false,
      status: 422,
      error: { code: 'VALIDATION', message: expect.any(String), fields: { name: 'ต้องมีชื่อ' } },
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it('AppError from the handler is returned as is', async () => {
    const { tenantAction } = setup();
    const action = tenantAction(
      { name: 'x.conflict', permission: 'catalog.manage', input: z.object({}) },
      async () => {
        throw new AppError('CONFLICT', 'ซ้ำ');
      },
    );
    expect(await action('shop-a', {})).toEqual({
      ok: false,
      status: 409,
      error: { code: 'CONFLICT', message: 'ซ้ำ' },
    });
  });

  it('unexpected errors become INTERNAL (500) without leaking details', async () => {
    const { tenantAction } = setup();
    const action = tenantAction(
      { name: 'x.boom', permission: 'catalog.manage', input: z.object({}) },
      async () => {
        throw new Error('connection string postgres://secret');
      },
    );
    const result = await action('shop-a', {});
    expect(result).toMatchObject({ ok: false, status: 500, error: { code: 'INTERNAL' } });
    expect(JSON.stringify(result)).not.toContain('secret');
  });
});

describe('ActionRegistry', () => {
  it('records every action with its permission and scoping flags', () => {
    const { registry, tenantAction } = setup();
    tenantAction(
      {
        name: 'appointments.get',
        permission: 'appointments.view',
        input: z.object({ id: z.uuid() }),
        appointmentScoped: true,
      },
      async () => null,
    );
    expect(registry.list()).toEqual([
      expect.objectContaining({ name: 'catalog.rename', permission: 'catalog.manage' }),
      expect.objectContaining({
        name: 'appointments.get',
        permission: 'appointments.view',
        appointmentScoped: true,
        appointmentListScoped: false,
        staffScopedInput: false,
      }),
    ]);
    expect(registry.get('appointments.get')?.invoke).toBeTypeOf('function');
  });

  it('refuses two actions with the same name', () => {
    const { tenantAction } = setup();
    expect(() =>
      tenantAction(
        { name: 'catalog.rename', permission: 'catalog.manage', input: z.object({}) },
        async () => null,
      ),
    ).toThrow(/already registered/);
  });
});
