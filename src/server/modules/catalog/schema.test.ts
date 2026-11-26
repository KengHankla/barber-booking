import { describe, expect, it } from 'vitest';
import { th } from '@/i18n/th';
import {
  createServiceSchema,
  createStaffSchema,
  linkStaffUserSchema,
  serviceValues,
  setStaffServicesSchema,
  updateServiceSchema,
} from './schema';

const t = th.services.errors;
const ID = '00000000-0000-4000-8000-000000000001';

const fieldErrors = (result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}) =>
  Object.fromEntries(
    (result.error?.issues ?? []).map((i) => [i.path.map(String).join('.'), i.message]),
  );

describe('createServiceSchema (US-05)', () => {
  const valid = { name: ' ตัดผมชาย ', durationMinutes: '45', price: '350', deposit: '' };

  it('parses form text into a trimmed name, integer minutes and minor units', () => {
    expect(serviceValues(createServiceSchema.parse(valid))).toEqual({
      name: 'ตัดผมชาย',
      durationMinutes: 45,
      priceMinor: 35_000,
      depositMinor: 0,
      active: true,
    });
  });

  it('accepts numbers and an explicit deposit and active flag', () => {
    expect(
      serviceValues(
        createServiceSchema.parse({
          name: 'ทำสี',
          durationMinutes: 120,
          price: 1800,
          deposit: '300',
          active: false,
        }),
      ),
    ).toMatchObject({ priceMinor: 180_000, depositMinor: 30_000, active: false });
  });

  it.each([
    ['0', t.durationPositive],
    ['-15', t.durationPositive],
    ['4', t.durationMin],
    ['481', t.durationMax],
    ['30.5', t.durationInteger],
    ['', t.durationRequired],
    ['abc', t.durationInteger],
  ])('duration %j -> %s', (durationMinutes, message) => {
    const result = createServiceSchema.safeParse({ ...valid, durationMinutes });
    expect(fieldErrors(result)).toEqual({ durationMinutes: message });
  });

  it.each([
    ['-1', t.priceNegative],
    ['', t.priceRequired],
    ['12.345', t.priceFormat],
    ['99999999', t.priceTooLarge],
  ])('price %j -> %s', (price, message) => {
    const result = createServiceSchema.safeParse({ ...valid, price });
    expect(fieldErrors(result).price).toBe(message);
  });

  it('rejects a negative deposit', () => {
    const result = createServiceSchema.safeParse({ ...valid, deposit: '-5' });
    expect(fieldErrors(result)).toEqual({ deposit: t.depositNegative });
  });

  it('rejects a deposit above the price', () => {
    const result = createServiceSchema.safeParse({ ...valid, price: '100', deposit: '100.01' });
    expect(fieldErrors(result)).toEqual({ deposit: t.depositAbovePrice });
  });

  it('accepts a deposit equal to the price', () => {
    expect(
      serviceValues(createServiceSchema.parse({ ...valid, price: '100', deposit: '100' }))
        .depositMinor,
    ).toBe(10_000);
  });

  it('is idempotent: the action validates, then the service validates the output again', () => {
    const once = createServiceSchema.parse({ ...valid, deposit: '99.50' });
    expect(createServiceSchema.parse(once)).toEqual(once);
    expect(serviceValues(createServiceSchema.parse(once))).toMatchObject({
      priceMinor: 35_000,
      depositMinor: 9_950,
    });
  });

  it('requires a name of at most 100 characters', () => {
    expect(fieldErrors(createServiceSchema.safeParse({ ...valid, name: '  ' }))).toEqual({
      name: t.nameRequired,
    });
    expect(fieldErrors(createServiceSchema.safeParse({ ...valid, name: 'ก'.repeat(101) }))).toEqual(
      { name: t.nameTooLong(100) },
    );
  });
});

describe('updateServiceSchema', () => {
  const input = { name: 'x', durationMinutes: 30, price: '10', deposit: '5' };

  it('needs a service id', () => {
    const result = updateServiceSchema.safeParse({ ...input, serviceId: 'nope' });
    expect(Object.keys(fieldErrors(result))).toEqual(['serviceId']);
  });

  it('applies the deposit rule too', () => {
    const result = updateServiceSchema.safeParse({ ...input, serviceId: ID, deposit: '20' });
    expect(fieldErrors(result)).toEqual({ deposit: t.depositAbovePrice });
    expect(serviceValues(updateServiceSchema.parse({ ...input, serviceId: ID }))).toMatchObject({
      serviceId: ID,
      priceMinor: 1_000,
      depositMinor: 500,
    });
  });
});

describe('staff schemas (US-06)', () => {
  it('creates a provider with a name only (no email, no account)', () => {
    expect(createStaffSchema.parse({ displayName: ' พี่นุ่น ' })).toEqual({
      displayName: 'พี่นุ่น',
      serviceIds: [],
    });
  });

  it('rejects an empty name with a Thai message', () => {
    expect(fieldErrors(createStaffSchema.safeParse({ displayName: ' ' }))).toEqual({
      displayName: th.staff.errors.nameRequired,
    });
  });

  it('de-duplicates service ids', () => {
    expect(setStaffServicesSchema.parse({ staffId: ID, serviceIds: [ID, ID] }).serviceIds).toEqual([
      ID,
    ]);
  });

  it('link accepts a user id or null (unlink)', () => {
    expect(linkStaffUserSchema.parse({ staffId: ID, userId: null })).toEqual({
      staffId: ID,
      userId: null,
    });
    expect(linkStaffUserSchema.safeParse({ staffId: ID, userId: 'x' }).success).toBe(false);
  });
});
