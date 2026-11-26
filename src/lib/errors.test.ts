import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppError, fromZodError, httpStatusOf, isAppError, toErrorBody } from './errors';

describe('AppError', () => {
  it('carries code, message and field errors', () => {
    const error = new AppError('VALIDATION', 'bad', { fields: { email: 'x' } });
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe('VALIDATION');
    expect(error.message).toBe('bad');
    expect(error.fields).toEqual({ email: 'x' });
  });

  it('uses a default Thai message per code', () => {
    expect(new AppError('NOT_FOUND').message).toBe('ไม่พบข้อมูลที่ต้องการ');
  });

  it('keeps the cause for logging', () => {
    const cause = new Error('db');
    expect(new AppError('INTERNAL', undefined, { cause }).cause).toBe(cause);
  });

  it.each([
    ['VALIDATION', 422],
    ['UNAUTHORIZED', 401],
    ['FORBIDDEN', 403],
    ['NOT_FOUND', 404],
    ['CONFLICT', 409],
    ['SLOT_TAKEN', 409],
    ['RATE_LIMITED', 429],
    ['INTERNAL', 500],
  ] as const)('%s maps to HTTP %i', (code, status) => {
    expect(httpStatusOf(code)).toBe(status);
  });
});

describe('toErrorBody', () => {
  it('serialises an AppError as { code, message, fields? }', () => {
    expect(toErrorBody(new AppError('CONFLICT', 'dup', { fields: { slug: 'taken' } }))).toEqual({
      code: 'CONFLICT',
      message: 'dup',
      fields: { slug: 'taken' },
    });
    expect(toErrorBody(new AppError('FORBIDDEN'))).toEqual({
      code: 'FORBIDDEN',
      message: 'คุณไม่มีสิทธิ์ทำรายการนี้',
    });
  });

  it('hides details of unknown errors', () => {
    expect(toErrorBody(new Error('password=secret'))).toEqual({
      code: 'INTERNAL',
      message: 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง',
    });
  });
});

describe('fromZodError', () => {
  it('builds VALIDATION with the first message per field path', () => {
    const schema = z.object({
      email: z.string().min(3, 'อีเมลสั้นไป').email('อีเมลไม่ถูกต้อง'),
      shop: z.object({ name: z.string().min(1, 'ต้องมีชื่อ') }),
    });
    const result = schema.safeParse({ email: 'a', shop: { name: '' } });
    if (result.success) throw new Error('expected failure');
    const error = fromZodError(result.error);
    expect(error.code).toBe('VALIDATION');
    expect(error.fields).toEqual({ email: 'อีเมลสั้นไป', 'shop.name': 'ต้องมีชื่อ' });
  });
});

describe('isAppError', () => {
  it('narrows, optionally by code', () => {
    expect(isAppError(new AppError('INTERNAL'))).toBe(true);
    expect(isAppError(new Error('x'))).toBe(false);
    expect(isAppError(new AppError('NOT_FOUND'), 'NOT_FOUND')).toBe(true);
    expect(isAppError(new AppError('NOT_FOUND'), 'FORBIDDEN')).toBe(false);
  });
});
