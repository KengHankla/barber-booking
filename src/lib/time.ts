/**
 * Time zone helpers. T2.7 extends this file into the single Luxon wrapper (ADR-0004); only the
 * zone list/validation needed by signup (T1.6) lives here for now.
 *
 * Note: ICU (Node 24) lists some zones under legacy ids (Asia/Calcutta, Asia/Saigon,
 * Europe/Kiev). Both the legacy and the current IANA name are accepted; the UI shows the current.
 */

const CURRENT_NAME: Readonly<Record<string, string>> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Europe/Kiev': 'Europe/Kyiv',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'America/Godthab': 'America/Nuuk',
  'Pacific/Enderbury': 'Pacific/Kanton',
};

/** Region/City form with the usual IANA capitalisation (rejects "asia/bangkok", "+07:00"). */
const IANA_NAME = /^(?:UTC|[A-Z][A-Za-z_-]*(?:\/[A-Z0-9][A-Za-z0-9_+-]*)+)$/;

let supported: ReadonlySet<string> | undefined;

function supportedSet(): ReadonlySet<string> {
  supported ??= new Set(Intl.supportedValuesOf('timeZone'));
  return supported;
}

/** IANA zone names for pickers, current names, sorted. */
export function listTimeZones(): string[] {
  return [...supportedSet()].map((zone) => CURRENT_NAME[zone] ?? zone).sort();
}

/**
 * True for an IANA zone name the runtime knows: listed by `Intl.supportedValuesOf('timeZone')`
 * or an alias that resolves to a listed zone. Offsets and wrong capitalisation are rejected.
 */
export function isValidZone(zone: string): boolean {
  if (!IANA_NAME.test(zone)) return false;
  if (supportedSet().has(zone)) return true;
  try {
    const resolved = new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions()
      .timeZone;
    return supportedSet().has(resolved) || resolved === 'UTC';
  } catch {
    return false;
  }
}
