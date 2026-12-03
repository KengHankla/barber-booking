import { describe, expect, it } from 'vitest';
import { RESERVED_SLUGS, isReservedSlug } from './reserved-slugs';
import {
  PASSWORD_MIN_LENGTH,
  shopSettingsSchema,
  signupSchema,
  slugSchema,
  suggestSlug,
} from './schema';

const valid = {
  shopName: '  ร้านสวยใจ ',
  ownerName: 'สมใจ',
  slug: 'suaijai',
  email: ' Owner@Example.COM ',
  password: 'a'.repeat(PASSWORD_MIN_LENGTH),
  timezone: 'Asia/Bangkok',
};

const fieldErrors = (input: unknown) => {
  const result = signupSchema.safeParse(input);
  if (result.success) return {};
  return Object.fromEntries(result.error.issues.map((i) => [i.path.join('.'), i.message]));
};

describe('signupSchema', () => {
  it('parses and normalises valid input', () => {
    expect(signupSchema.parse(valid)).toEqual({
      ...valid,
      shopName: 'ร้านสวยใจ',
      email: 'owner@example.com',
    });
  });

  it('requires a password of at least 10 characters', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(10);
    expect(fieldErrors({ ...valid, password: 'a'.repeat(9) })).toHaveProperty('password');
    expect(fieldErrors({ ...valid, password: 'a'.repeat(10) })).toEqual({});
  });

  it('caps the password length (argon2 DoS guard)', () => {
    expect(fieldErrors({ ...valid, password: 'a'.repeat(129) })).toHaveProperty('password');
  });

  it('rejects an invalid email with a Thai message', () => {
    expect(fieldErrors({ ...valid, email: 'not-an-email' }).email).toMatch(/อีเมล/);
  });

  it('requires shop name and owner name', () => {
    const errors = fieldErrors({ ...valid, shopName: '   ', ownerName: '' });
    expect(Object.keys(errors).sort()).toEqual(['ownerName', 'shopName']);
  });

  it('accepts only IANA time zones', () => {
    expect(fieldErrors({ ...valid, timezone: 'Pacific/Auckland' })).toEqual({});
    expect(fieldErrors({ ...valid, timezone: 'Mars/Olympus' })).toHaveProperty('timezone');
    expect(fieldErrors({ ...valid, timezone: '+07:00' })).toHaveProperty('timezone');
  });

  it('reports every bad field at once', () => {
    expect(Object.keys(fieldErrors({})).sort()).toEqual([
      'email',
      'ownerName',
      'password',
      'shopName',
      'slug',
      'timezone',
    ]);
  });
});

describe('slugSchema', () => {
  it('lowercases and trims', () => {
    expect(slugSchema.parse(' SuaiJai-2 ')).toBe('suaijai-2');
  });

  it.each(['ab', 'a'.repeat(41), '-abc', 'abc-', 'ab_c', 'ร้าน', 'a b c'])(
    'rejects %j (schema.md regex)',
    (slug) => {
      expect(slugSchema.safeParse(slug).success).toBe(false);
    },
  );

  it.each(['abc', 'a'.repeat(40), 'shop-1', '123'])('accepts %j', (slug) => {
    expect(slugSchema.safeParse(slug).success).toBe(true);
  });

  it('rejects reserved words with the generic message, case-insensitively', () => {
    const result = slugSchema.safeParse('ADMIN');
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('ลิงก์นี้ไม่สามารถใช้ได้');
  });
});

describe('reserved slugs', () => {
  it('contains the routes from architecture.md section 4', () => {
    for (const word of [
      'app',
      'api',
      'b',
      'login',
      'signup',
      'invite',
      'admin',
      '_next',
      'static',
      'assets',
      'health',
      'www',
    ]) {
      expect(RESERVED_SLUGS).toContain(word);
    }
  });

  it('is all lower case without duplicates', () => {
    expect(RESERVED_SLUGS.every((s) => s === s.toLowerCase())).toBe(true);
    expect(new Set(RESERVED_SLUGS).size).toBe(RESERVED_SLUGS.length);
  });

  it('isReservedSlug ignores case', () => {
    expect(isReservedSlug('Login')).toBe(true);
    expect(isReservedSlug('suaijai')).toBe(false);
  });
});

describe('suggestSlug', () => {
  it('appends -2, staying within 40 characters', () => {
    expect(suggestSlug('suaijai')).toBe('suaijai-2');
    const long = 'a'.repeat(40);
    expect(suggestSlug(long)).toBe(`${'a'.repeat(38)}-2`);
    expect(slugSchema.safeParse(suggestSlug(long)).success).toBe(true);
  });

  it('increments an existing numeric suffix', () => {
    expect(suggestSlug('suaijai-2')).toBe('suaijai-3');
  });
});

describe('shopSettingsSchema (US-09)', () => {
  it('trims the name and accepts an IANA zone', () => {
    expect(shopSettingsSchema.parse({ name: '  ร้านใหม่ ', timezone: 'Pacific/Auckland' })).toEqual({
      name: 'ร้านใหม่',
      timezone: 'Pacific/Auckland',
    });
  });

  it.each(['Mars/Olympus', '+07:00', 'asia/bangkok', '', 42])(
    'rejects timezone %j with a Thai message',
    (timezone) => {
      const result = shopSettingsSchema.safeParse({ name: 'ร้าน', timezone });
      expect(result.success).toBe(false);
      expect(result.error!.issues[0]!.path).toEqual(['timezone']);
      expect(result.error!.issues[0]!.message).toMatch(/เขตเวลา/);
    },
  );

  it('requires a name of at most 100 characters', () => {
    expect(shopSettingsSchema.safeParse({ name: '   ', timezone: 'Asia/Bangkok' }).success).toBe(
      false,
    );
    expect(
      shopSettingsSchema.safeParse({ name: 'ก'.repeat(101), timezone: 'Asia/Bangkok' }).success,
    ).toBe(false);
  });
});
