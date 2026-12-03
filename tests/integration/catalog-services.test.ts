import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { th } from '@/i18n/th';
import { isAppError } from '@/lib/errors';
import { services } from '@/server/db/schema';
import type { TenantContext } from '@/server/modules/_shared/context';
import {
  createService,
  listPublicServices,
  listServices,
  setServiceActive,
  updateService,
} from '@/server/modules/catalog/service';
import { connectSystem, seedTenant, truncateAll, type SeededTenant } from './helpers';

/** T2.2 (US-05): owner adds, edits and closes services; closing never deletes the row. */
const system = connectSystem();
let A: SeededTenant;
let B: SeededTenant;
let ownerA: TenantContext;
let ownerB: TenantContext;

afterAll(async () => {
  await system.close();
});

beforeEach(async () => {
  await truncateAll(system.db);
  A = await seedTenant(system.db, 'catalog-a');
  B = await seedTenant(system.db, 'catalog-b');
  ownerA = { tenantId: A.tenantId, userId: A.ownerUserId, role: 'owner', staffId: null };
  ownerB = { tenantId: B.tenantId, userId: B.ownerUserId, role: 'owner', staffId: null };
});

async function rejection(promise: Promise<unknown>) {
  return promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (e: unknown) => e,
  );
}

const haircut = { name: 'ตัดผมหญิง', durationMinutes: '45', price: '350', deposit: '' };
const rowsOf = (tenantId: string) =>
  system.db.select().from(services).where(eq(services.tenantId, tenantId));

describe('createService', () => {
  it('stores minor units in the shop of the caller only', async () => {
    const { id } = await createService(ownerA, { ...haircut, deposit: '100' });
    expect(await rowsOf(A.tenantId)).toEqual([
      expect.objectContaining({
        id,
        name: 'ตัดผมหญิง',
        durationMinutes: 45,
        priceMinor: 35_000,
        depositMinor: 10_000,
        active: true,
      }),
    ]);
    expect(await rowsOf(B.tenantId)).toEqual([]);
  });

  it.each([
    [{ durationMinutes: '0' }, 'durationMinutes', th.services.errors.durationPositive],
    [{ price: '-1' }, 'price', th.services.errors.priceNegative],
    [{ deposit: '500' }, 'deposit', th.services.errors.depositAbovePrice],
  ])('rejects %j with a Thai field message and writes nothing', async (patch, field, message) => {
    const error = await rejection(createService(ownerA, { ...haircut, ...patch }));
    expect(isAppError(error, 'VALIDATION')).toBe(true);
    expect((error as { fields: Record<string, string> }).fields[field]).toBe(message);
    expect(await rowsOf(A.tenantId)).toEqual([]);
  });
});

describe('updateService', () => {
  it('changes every field', async () => {
    const { id } = await createService(ownerA, haircut);
    await updateService(ownerA, {
      serviceId: id,
      name: 'ตัดผมสั้น',
      durationMinutes: 30,
      price: '299.50',
      deposit: '50',
      active: false,
    });
    expect((await rowsOf(A.tenantId))[0]).toMatchObject({
      name: 'ตัดผมสั้น',
      durationMinutes: 30,
      priceMinor: 29_950,
      depositMinor: 5_000,
      active: false,
    });
  });

  it("another shop's service id is NOT_FOUND and unchanged (RLS)", async () => {
    const { id } = await createService(ownerB, haircut);
    const error = await rejection(
      updateService(ownerA, { ...haircut, serviceId: id, name: 'hijack' }),
    );
    expect(isAppError(error, 'NOT_FOUND')).toBe(true);
    expect((await rowsOf(B.tenantId))[0]!.name).toBe('ตัดผมหญิง');
  });
});

describe('setServiceActive (US-05 AC2)', () => {
  it('closing keeps the row and hides it from the public list; reopening shows it again', async () => {
    const { id } = await createService(ownerA, haircut);
    const { id: other } = await createService(ownerA, { ...haircut, name: 'สระไดร์' });

    await setServiceActive(ownerA, { serviceId: id, active: false });
    expect(await rowsOf(A.tenantId)).toHaveLength(2);
    expect((await listPublicServices(A.tenantId)).map((s) => s.id)).toEqual([other]);

    await setServiceActive(ownerA, { serviceId: id, active: true });
    expect((await listPublicServices(A.tenantId)).map((s) => s.id).sort()).toEqual(
      [id, other].sort(),
    );
  });

  it("another shop's service is NOT_FOUND", async () => {
    const { id } = await createService(ownerB, haircut);
    const error = await rejection(setServiceActive(ownerA, { serviceId: id, active: false }));
    expect(isAppError(error, 'NOT_FOUND')).toBe(true);
  });
});

describe('listServices', () => {
  it('lists open and closed services of this shop with its currency', async () => {
    await createService(ownerA, { ...haircut, name: 'ข' });
    const { id: closed } = await createService(ownerA, { ...haircut, name: 'ก' });
    await setServiceActive(ownerA, { serviceId: closed, active: false });
    await createService(ownerB, { ...haircut, name: 'B only' });
    await system.db.execute(sql`update tenants set currency = 'NZD' where id = ${A.tenantId}`);

    const result = await listServices(ownerA);
    expect(result.currency).toBe('NZD');
    expect(result.services.map((s) => [s.name, s.active])).toEqual([
      ['ก', false],
      ['ข', true],
    ]);
  });
});
