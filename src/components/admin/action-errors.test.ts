import { describe, expect, it } from 'vitest';
import { toFormFailure } from './action-errors';

const ORDER = ['name', 'timezone'] as const;

describe('toFormFailure', () => {
  it('puts field errors under the fields, focuses the first in form order, lists all', () => {
    const failure = toFormFailure(
      {
        code: 'VALIDATION',
        message: 'ข้อมูลไม่ถูกต้อง',
        fields: { timezone: 'เขตเวลาไม่ถูกต้อง', name: 'กรุณากรอกชื่อร้าน' },
      },
      ORDER,
      'กรุณาแก้ไขข้อมูลที่ไม่ถูกต้อง',
    );
    expect(failure.fields).toEqual([
      { name: 'name', errors: ['กรุณากรอกชื่อร้าน'] },
      { name: 'timezone', errors: ['เขตเวลาไม่ถูกต้อง'] },
    ]);
    expect(failure.firstField).toBe('name');
    expect(failure.notice.text).toBe('กรุณาแก้ไขข้อมูลที่ไม่ถูกต้อง');
    expect(failure.notice.details).toHaveLength(2);
  });

  it('an error without fields shows the server message only', () => {
    const failure = toFormFailure(
      { code: 'RATE_LIMITED', message: 'ทำรายการบ่อยเกินไป' },
      ORDER,
      'summary',
    );
    expect(failure).toEqual({
      fields: [],
      firstField: null,
      notice: { kind: 'error', text: 'ทำรายการบ่อยเกินไป' },
    });
  });

  it('keeps messages for keys that are not form fields in the summary', () => {
    const failure = toFormFailure(
      { code: 'VALIDATION', message: 'ข้อมูลไม่ถูกต้อง', fields: { _: 'ข้อมูลไม่ครบ' } },
      ORDER,
      'summary',
    );
    expect(failure.fields).toEqual([]);
    expect(failure.firstField).toBeNull();
    expect(failure.notice).toEqual({
      kind: 'error',
      text: 'ข้อมูลไม่ถูกต้อง',
      details: ['ข้อมูลไม่ครบ'],
    });
  });
});
