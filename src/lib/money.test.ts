import { describe, expect, it } from 'vitest';
import { formatMoney, minorToInput, parseMoneyInput } from './money';

describe('parseMoneyInput (major units with up to 2 decimals -> integer minor units)', () => {
  it.each([
    ['350', 35_000],
    ['0', 0],
    ['1,800', 180_000],
    [' 99.5 ', 9_950],
    ['12.34', 1_234],
    [250, 25_000],
    [0.1, 10],
  ])('%j -> %i', (input, minor) => {
    expect(parseMoneyInput(input)).toEqual({ ok: true, minor });
  });

  it.each([
    ['-1', 'negative'],
    [-0.5, 'negative'],
    ['', 'empty'],
    ['   ', 'empty'],
    ['abc', 'format'],
    ['1.234', 'format'],
    ['1e3', 'format'],
    [Number.NaN, 'format'],
    ['10000001', 'tooLarge'],
  ])('%j -> %s', (input, reason) => {
    expect(parseMoneyInput(input)).toEqual({ ok: false, reason });
  });
});

describe('formatMoney', () => {
  it('formats THB minor units for Thai readers', () => {
    expect(formatMoney(180_000, 'THB')).toBe('฿1,800');
    expect(formatMoney(35_050, 'THB')).toBe('฿350.50');
    expect(formatMoney(0, 'THB')).toBe('฿0');
  });

  it('shows the currency code for other currencies', () => {
    expect(formatMoney(4_500, 'NZD')).toContain('45');
    expect(formatMoney(4_500, 'NZD')).toMatch(/NZ\$|NZD/);
  });
});

describe('minorToInput', () => {
  it.each([
    [35_000, '350'],
    [35_050, '350.50'],
    [0, '0'],
    [5, '0.05'],
  ])('%i -> %j', (minor, text) => {
    expect(minorToInput(minor)).toBe(text);
  });
});
