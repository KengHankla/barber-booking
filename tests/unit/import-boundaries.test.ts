import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * Proves the dependency rules of docs/architecture.md section 3 are enforced by ESLint.
 * Lints a one-line import as if it lived at `filePath` (the file does not need to exist).
 */
const eslint = new ESLint();

const IMPORT_RULES = new Set(['no-restricted-imports', '@typescript-eslint/no-restricted-imports']);

/** Number of messages from `rules` when `code` is linted as if it lived at `filePath`. */
async function ruleErrors(filePath: string, code: string, rules: Set<string>): Promise<number> {
  const [result] = await eslint.lintText(code, { filePath });
  return result!.messages.filter((msg) => msg.ruleId !== null && rules.has(msg.ruleId)).length;
}

function restrictedImportErrors(filePath: string, specifier: string): Promise<number> {
  return ruleErrors(filePath, `import * as m from '${specifier}';\nexport { m };\n`, IMPORT_RULES);
}

const cases: Array<[file: string, specifier: string, allowed: boolean]> = [
  // UI layer
  ['src/app/page.tsx', '@/server/db/client', false],
  ['src/app/page.tsx', '@/server/db/system', false],
  ['src/app/page.tsx', '@/server/modules/tenants/queries', false],
  ['src/app/page.tsx', '@/server/modules/tenants/service', true],
  ['src/app/page.tsx', '@/server/modules/tenants/schema', true],
  ['src/app/page.tsx', '../lib/env', false],
  // app -> auth helpers: narrow allowlist (session, tenant context, tenantAction)
  ['src/app/app/[tenantSlug]/page.tsx', '@/server/auth/tenant-context', true],
  ['src/app/app/page.tsx', '@/server/auth/session', true],
  ['src/app/app/[tenantSlug]/members/actions.ts', '@/server/auth/tenant-action', true],
  ['src/app/app/[tenantSlug]/members/page.tsx', '@/server/auth/policy', true],
  ['src/app/(auth)/signup/actions.ts', '@/server/auth/client-ip', true],
  ['src/app/app/page.tsx', '@/server/auth/config', false],
  ['src/app/app/page.tsx', '@/server/auth/login', false],
  ['src/app/app/page.tsx', '@/server/auth/password', false],
  ['src/app/api/auth/[...nextauth]/route.ts', '@/server/auth/config', true],
  ['src/app/api/auth/[...nextauth]/route.ts', '@/server/auth/login', false],
  ['src/app/api/auth/[...nextauth]/route.ts', '@/server/db/system', false],
  // webhook handlers are on the system-client allowlist
  ['src/app/api/webhooks/payments/[provider]/route.ts', '@/server/db/system', true],
  ['src/app/api/webhooks/payments/[provider]/route.ts', '@/server/db/client', false],
  // services
  ['src/server/modules/tenants/service.ts', '@/server/db/tenant', true],
  ['src/server/modules/tenants/service.ts', '@/server/db/schema', true],
  ['src/server/modules/tenants/service.ts', '@/server/db/system', false],
  ['src/server/modules/tenants/service.ts', '@/server/db/client', false],
  ['src/server/modules/tenants/service.ts', '@/server/db/errors', true],
  ['src/server/modules/tenants/lookup.ts', '@/server/db/system', true],
  // signup writes and rate-limit counters need the system client (no tenant context / SYS table)
  ['src/server/modules/tenants/registration.ts', '@/server/db/system', true],
  ['src/server/modules/tenants/registration.ts', '@/server/db/client', false],
  ['src/server/modules/auth/rate-limit.ts', '@/server/db/system', true],
  ['src/server/modules/auth/rate-limit.ts', '@/server/db/client', false],
  ['src/server/modules/auth/other.ts', '@/server/db/system', false],
  // invitation acceptance has no tenant context yet (schema.md invitations)
  ['src/server/modules/memberships/acceptance.ts', '@/server/db/system', true],
  ['src/server/modules/memberships/acceptance.ts', '@/server/db/client', false],
  ['src/server/modules/memberships/service.ts', '@/server/db/system', false],
  ['src/server/modules/tenants/registration.ts', '@/server/db/connection', true],
  ['src/server/jobs/tick.ts', '@/server/db/system', true],
  // auth: system client yes, tenant client no
  ['src/server/auth/config.ts', '@/server/db/system', true],
  ['src/server/auth/config.ts', '@/server/db/tenant', false],
  // everything else: no DB
  ['src/lib/links.ts', '@/server/db/client', false],
  ['src/server/adapters/clock.ts', '@/server/db/system', false],
  // Luxon is wrapped by lib/time.ts only (ADR-0004)
  ['src/lib/time.ts', 'luxon', true],
  ['src/lib/time.ts', '@/server/db/client', false],
  ['src/server/modules/availability/service.ts', 'luxon', false],
  ['src/app/page.tsx', 'luxon', false],
  ['scripts/seed.ts', 'luxon', false],
  ['tests/integration/x.test.ts', 'luxon', false],
  // Domain pure code takes BookingPolicy as a parameter (architecture.md 10.1, T2.6):
  // no runtime import of server/config, server/db or adapters
  ['src/server/modules/availability/slots.ts', '@/server/config/booking-policy', false],
  ['src/server/modules/availability/slots.ts', '@/server/db/schema', false],
  ['src/server/modules/availability/slots.ts', '@/server/adapters/clock', false],
  ['src/server/modules/availability/slots.ts', 'luxon', false],
  ['src/server/modules/availability/slots.ts', '@/lib/time', true],
  ['src/server/modules/availability/types.ts', '@/server/config/booking-policy', false],
  ['src/server/modules/appointments/appointment-state.ts', '@/server/config/booking-policy', false],
  ['src/server/modules/availability/service.ts', '@/server/config/booking-policy', true],
  ['src/server/modules/tenants/settings.ts', '@/server/config/booking-policy', true],
  // antd: dashboard + auth + shared components only (ADR-0008)
  ['src/app/app/[tenantSlug]/settings/SettingsForm.tsx', 'antd', true],
  ['src/app/app/layout.tsx', 'antd', true],
  ['src/app/(auth)/login/LoginForm.tsx', 'antd', true],
  ['src/app/(auth)/layout.tsx', 'antd/locale/th_TH', true],
  ['src/components/app-shell/AppShell.tsx', 'antd', true],
  ['src/components/admin/AdminProviders.tsx', '@ant-design/nextjs-registry', true],
  ['src/styles/antd-theme.ts', 'antd', true],
  ['src/app/app/[tenantSlug]/settings/actions.ts', '@/server/db/client', false],
  ['src/app/[slug]/page.tsx', 'antd', false],
  ['src/app/[slug]/BookingWizard.tsx', '@ant-design/icons', false],
  ['src/app/[slug]/page.tsx', 'antd/locale/th_TH', false],
  ['src/app/[slug]/page.tsx', '@/components/app-shell/AppShell', false],
  ['src/app/[slug]/page.tsx', '@/components/admin/AdminProviders', false],
  ['src/app/[slug]/page.tsx', '@/components/public/SlotList', true],
  ['src/app/[slug]/page.tsx', '@/server/modules/tenants/service', true],
  ['src/app/[slug]/page.tsx', '@/server/db/client', false],
  ['src/app/layout.tsx', 'antd', false],
  ['src/app/forbidden.tsx', 'antd', false],
  ['src/app/page.tsx', '@ant-design/nextjs-registry', false],
  ['src/components/public/SlotList.tsx', 'antd', false],
  ['src/lib/money.ts', 'antd', false],
  ['src/server/modules/tenants/service.ts', 'antd', false],
  // Dayjs only in the antd date bridge; people-facing dates use lib/time
  ['src/components/admin/date/local-date-value.ts', 'dayjs', true],
  ['src/components/admin/date/LocalDatePicker.tsx', 'dayjs/plugin/buddhistEra', true],
  ['src/app/app/[tenantSlug]/time-off/TimeOffPanel.tsx', 'dayjs', false],
  ['src/components/app-shell/AppShell.tsx', 'dayjs', false],
  ['src/lib/time.ts', 'dayjs', false],
  ['tests/integration/x.test.ts', 'dayjs', false],
];

describe('import boundaries (architecture.md section 3)', () => {
  // First lint loads the whole config and plugins (several seconds on a cold cache).
  beforeAll(() => restrictedImportErrors('src/lib/warmup.ts', 'zod'), 60_000);

  it.each(cases)('%s importing %s -> allowed=%s', async (file, specifier, allowed) => {
    const errors = await restrictedImportErrors(file, specifier);
    expect(errors === 0).toBe(allowed);
  });
});

describe('pure domain may use config types only (architecture.md 10.1)', () => {
  it.each([
    'src/server/modules/availability/slots.ts',
    'src/server/modules/availability/types.ts',
    'src/server/modules/appointments/appointment-state.ts',
  ])('%s: import type from server/config is allowed', async (file) => {
    const code = [
      "import type { BookingPolicy } from '@/server/config/booking-policy';",
      'export type P = BookingPolicy;',
      '',
    ].join('\n');
    expect(await ruleErrors(file, code, IMPORT_RULES)).toBe(0);
  });

  it('a value import of the same module is rejected', async () => {
    const code = [
      "import { getBookingPolicy } from '@/server/config/booking-policy';",
      'export { getBookingPolicy };',
      '',
    ].join('\n');
    expect(await ruleErrors('src/server/modules/availability/slots.ts', code, IMPORT_RULES)).toBe(
      1,
    );
  });
});

describe('date formatting only in lib/time.ts (ADR-0004, T2.7)', () => {
  const RULES = new Set(['no-restricted-properties', 'no-restricted-syntax']);
  const snippets = [
    'export const s = new Date().toLocaleDateString();',
    "export const s = new Date().toLocaleTimeString('th-TH');",
    "export const s = new Date().toLocaleString('th-TH');",
    "export const f = new Intl.DateTimeFormat('th-TH');",
    'export const f = Intl.DateTimeFormat();',
  ];

  it.each(snippets)('rejects %j outside lib/time.ts', async (code) => {
    expect(await ruleErrors('src/app/page.tsx', code, RULES)).toBeGreaterThan(0);
    expect(await ruleErrors('src/server/modules/x/service.ts', code, RULES)).toBeGreaterThan(0);
    expect(await ruleErrors('scripts/seed.ts', code, RULES)).toBeGreaterThan(0);
  });

  it.each(snippets)('allows %j in lib/time.ts', async (code) => {
    expect(await ruleErrors('src/lib/time.ts', code, RULES)).toBe(0);
  });

  it('allows Intl.NumberFormat for numbers and money', async () => {
    const code = "export const f = new Intl.NumberFormat('th-TH');";
    expect(await ruleErrors('src/app/page.tsx', code, RULES)).toBe(0);
  });
});
