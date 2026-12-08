import { describe, expect, it } from 'vitest';
import { getPgError, isPgError, mapDatabaseError, PG_ERROR } from './errors';

const pgError = (code: string, constraint_name?: string) =>
  Object.assign(new Error('pg'), { code, constraint_name });

describe('getPgError / isPgError', () => {
  it('maps SQLSTATE 23P01 to SLOT_TAKEN without leaking constraint details', () => {
    expect(mapDatabaseError(pgError('23P01', 'appointments_no_overlap'))).toMatchObject({
      code: 'SLOT_TAKEN',
    });
    expect(mapDatabaseError(pgError('23P01', 'other_constraint'))).toMatchObject({
      code: 'SLOT_TAKEN',
    });
  });
  it('reads a direct postgres.js error', () => {
    expect(getPgError(pgError('23P01', 'appointments_no_overlap'))).toEqual({
      code: '23P01',
      constraint: 'appointments_no_overlap',
    });
  });

  it('unwraps the cause chain (DrizzleQueryError wraps the driver error)', () => {
    const wrapped = new Error('Failed query', {
      cause: pgError(PG_ERROR.EXCLUSION_VIOLATION, 'appointments_no_overlap'),
    });
    expect(isPgError(wrapped, PG_ERROR.EXCLUSION_VIOLATION, 'appointments_no_overlap')).toBe(true);
    expect(isPgError(wrapped, PG_ERROR.EXCLUSION_VIOLATION, 'other_constraint')).toBe(false);
    expect(isPgError(wrapped, PG_ERROR.UNIQUE_VIOLATION)).toBe(false);
  });

  it('ignores non-SQLSTATE codes such as Node system errors', () => {
    expect(getPgError(Object.assign(new Error('x'), { code: 'ECONNREFUSED' }))).toBeUndefined();
    expect(getPgError('boom')).toBeUndefined();
    expect(getPgError(undefined)).toBeUndefined();
  });

  it('stops on cyclic causes', () => {
    const a: { cause?: unknown } = {};
    a.cause = a;
    expect(getPgError(a)).toBeUndefined();
  });
});
