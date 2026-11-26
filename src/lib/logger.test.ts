import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from './logger';

function capture() {
  const lines: Record<string, unknown>[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(JSON.parse(String(chunk)) as Record<string, unknown>);
      callback();
    },
  });
  return { lines, stream };
}

describe('logger', () => {
  it('writes structured JSON with bound context (requestId, tenantId)', () => {
    const { lines, stream } = capture();
    const log = createLogger({ level: 'info' }, stream).child({ requestId: 'r1', tenantId: 't1' });
    log.info({ action: 'signup' }, 'done');
    expect(lines[0]).toMatchObject({
      level: 30,
      msg: 'done',
      requestId: 'r1',
      tenantId: 't1',
      action: 'signup',
    });
  });

  it('redacts secrets and PII', () => {
    const { lines, stream } = capture();
    createLogger({ level: 'info' }, stream).info(
      {
        password: 'pw-value',
        passwordHash: 'hash-value',
        email: 'a@b.example',
        token: 'token-value',
        customer: { email: 'c@d.example', phone: '0812345678', name: 'Somchai' },
        headers: { authorization: 'Bearer abc', cookie: 'cookie-value' },
        ok: 1,
      },
      'x',
    );
    const line = JSON.stringify(lines[0]);
    for (const leaked of [
      'pw-value',
      'hash-value',
      'a@b.example',
      'token-value',
      'c@d.example',
      '0812345678',
      'Somchai',
      'Bearer abc',
      'cookie-value',
    ]) {
      expect(line).not.toContain(leaked);
    }
    expect(lines[0]).toMatchObject({ ok: 1 });
  });

  it('drops SQL params from query errors (they can hold emails or password hashes)', () => {
    const { lines, stream } = capture();
    const cause = Object.assign(new Error('duplicate key'), { code: '23505' });
    const err = new Error(
      'Failed query: insert into "users" ("email", "password_hash") values ($1, $2)\nparams: owner@x.example,$argon2id$v=19$abc',
      { cause },
    );
    createLogger({ level: 'info' }, stream).error({ err }, 'failed');
    const line = JSON.stringify(lines[0]);
    expect(line).not.toContain('owner@x.example');
    expect(line).not.toContain('$argon2id');
    expect(lines[0]).toMatchObject({
      err: {
        type: 'Error',
        message: expect.stringContaining('insert into "users"'),
        pgCode: '23505',
      },
    });
  });

  it('respects the level', () => {
    const { lines, stream } = capture();
    createLogger({ level: 'warn' }, stream).info('hidden');
    expect(lines).toEqual([]);
  });
});
