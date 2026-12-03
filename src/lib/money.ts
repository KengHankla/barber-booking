/**
 * Money helpers (schema.md section 1: amounts are integer minor units, e.g. satang). People type
 * and read major units (บาท); conversion happens only here.
 */

/** Largest amount a shop may enter, in major units (keeps minor units well inside int4). */
export const MONEY_MAX_MAJOR = 10_000_000;

const MONEY_TEXT = /^(\d+)(?:\.(\d{1,2}))?$/;

export type MoneyParseResult =
  { ok: true; minor: number } | { ok: false; reason: 'empty' | 'negative' | 'format' | 'tooLarge' };

/**
 * Parses an amount typed in major units (`350`, `1,800`, `99.5`) into integer minor units.
 * Thousands separators are ignored; more than 2 decimals, exponents and signs are rejected.
 */
export function parseMoneyInput(input: string | number): MoneyParseResult {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return { ok: false, reason: 'format' };
    if (input < 0) return { ok: false, reason: 'negative' };
    return parseMoneyInput(String(input));
  }
  const text = input.trim().replace(/,/g, '');
  if (text === '') return { ok: false, reason: 'empty' };
  if (text.startsWith('-')) return { ok: false, reason: 'negative' };
  const match = MONEY_TEXT.exec(text);
  if (!match) return { ok: false, reason: 'format' };
  const major = Number(match[1]);
  const fraction = Number((match[2] ?? '').padEnd(2, '0'));
  const minor = major * 100 + fraction;
  if (minor > MONEY_MAX_MAJOR * 100) return { ok: false, reason: 'tooLarge' };
  return { ok: true, minor };
}

/** Minor units -> text for an input box (`35000` -> `350`, `35050` -> `350.50`). */
export function minorToInput(minor: number): string {
  const major = Math.floor(minor / 100);
  const fraction = minor % 100;
  return fraction === 0 ? String(major) : `${major}.${String(fraction).padStart(2, '0')}`;
}

/**
 * Minor units -> display text in the shop's currency (Thai number formatting). Whole amounts
 * have no decimals (`฿1,800`, as in screens.md); others show two (`฿350.50`).
 */
export function formatMoney(minor: number, currency: string): string {
  const digits = minor % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat('th-TH', {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(minor / 100);
}
