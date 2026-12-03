import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ActionResult } from '@/lib/errors';
import {
  createServiceAction,
  setServiceActiveAction,
  updateServiceAction,
} from '@/app/app/[tenantSlug]/services/actions';
import {
  copyScheduleAction,
  saveScheduleAction,
} from '@/app/app/[tenantSlug]/staff/[staffId]/schedule/actions';
import {
  createStaffAction,
  linkStaffUserAction,
  renameStaffAction,
  setStaffActiveAction,
  setStaffServicesAction,
} from '@/app/app/[tenantSlug]/staff/actions';
import { createTimeOffAction, deleteTimeOffAction } from '@/app/app/[tenantSlug]/time-off/actions';
import { runAs } from '../helpers/as-user';
import { dataFingerprint, seedTwoTenants, type TwoTenants } from '../helpers/two-tenants';
import { connectSystem, truncateAll } from './helpers';

/**
 * T2.2-T2.5 through the real Server Actions: the owner can do each step with VALID input, while
 * staff sending the same valid input gets 403 and nothing changes (the generic matrix only sends
 * `{}`, which could never write anything).
 */
vi.mock('@/server/auth/session', async () => (await import('../helpers/as-user')).sessionMock);

const system = connectSystem();
let world: TwoTenants;

beforeAll(async () => {
  await truncateAll(system.db);
  world = await seedTwoTenants(system.db);
});

afterAll(async () => {
  await system.close();
});

const ok = <T>(result: ActionResult<T>): T => {
  if (!result.ok) throw new Error(`expected ok, got ${result.status} ${result.error.message}`);
  return result.data;
};

describe('owner end to end, staff refused with valid input', () => {
  it('every step works for the owner and is 403 without change for staff', async () => {
    const A = world.A;
    const slug = A.slug;
    const owner = <T>(fn: () => Promise<ActionResult<T>>) => runAs(A.ownerUserId, fn);

    const service = ok(
      await owner(() =>
        createServiceAction(slug, { name: 'ตัดผม', durationMinutes: '30', price: '200' }),
      ),
    );
    const provider = ok(
      await owner(() =>
        createStaffAction(slug, { displayName: 'ช่างใหม่', serviceIds: [service.id] }),
      ),
    );
    const week = [
      { weekday: 1, shifts: [{ startMinute: '09:00', endMinute: '18:00' }], breaks: [] },
    ];
    const dayOff = ok(
      await owner(() =>
        createTimeOffAction(slug, {
          staffId: null,
          startDate: '2026-12-31',
          endDate: '2026-12-31',
        }),
      ),
    );

    const calls: [string, () => Promise<ActionResult<unknown>>][] = [
      [
        'services.create',
        () => createServiceAction(slug, { name: 'x', durationMinutes: 30, price: 1 }),
      ],
      [
        'services.update',
        () =>
          updateServiceAction(slug, {
            serviceId: service.id,
            name: 'y',
            durationMinutes: 30,
            price: 1,
          }),
      ],
      [
        'services.setActive',
        () => setServiceActiveAction(slug, { serviceId: service.id, active: false }),
      ],
      ['staff.create', () => createStaffAction(slug, { displayName: 'z' })],
      ['staff.rename', () => renameStaffAction(slug, { staffId: provider.id, displayName: 'z' })],
      [
        'staff.setActive',
        () => setStaffActiveAction(slug, { staffId: provider.id, active: false }),
      ],
      [
        'staff.setServices',
        () => setStaffServicesAction(slug, { staffId: provider.id, serviceIds: [] }),
      ],
      [
        'staff.linkUser',
        () => linkStaffUserAction(slug, { staffId: provider.id, userId: A.unlinkedStaffUserId }),
      ],
      ['schedule.save', () => saveScheduleAction(slug, { staffId: A.staffId, days: week })],
      [
        'schedule.copy',
        () => copyScheduleAction(slug, { fromStaffId: provider.id, toStaffIds: [A.staffId] }),
      ],
      [
        'timeOff.create',
        () =>
          createTimeOffAction(slug, {
            staffId: A.staffId,
            startDate: '2026-12-01',
            endDate: '2026-12-01',
          }),
      ],
      ['timeOff.delete', () => deleteTimeOffAction(slug, { timeOffId: dayOff.id })],
    ];

    for (const userId of [A.staffUserId, A.unlinkedStaffUserId]) {
      for (const [name, call] of calls) {
        const before = await dataFingerprint(system.db);
        const result = await runAs(userId, call);
        expect(result, name).toMatchObject({ ok: false, status: 403 });
        expect(await dataFingerprint(system.db), name).toBe(before);
      }
    }

    // The same calls succeed for the owner.
    for (const [name, call] of calls) {
      expect((await owner(call)).ok, name).toBe(true);
    }
  });
});
