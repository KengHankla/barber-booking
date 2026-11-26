import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import prettier from 'eslint-config-prettier/flat';

/**
 * Dependency rules (docs/architecture.md section 3), enforced with no-restricted-imports.
 *
 * ESLint flat config does not merge options of the same rule: the LAST matching block wins.
 * So each block below lists the complete set of restrictions for its files, ordered from the
 * most general (src/**) to the most specific (allowlisted files).
 */

const DB_ANY = ['@/server/db', '@/server/db/**'];
const DB_SYSTEM = ['@/server/db/system'];
// gitignore-style patterns: a path under an excluded folder cannot be re-included, so exclude
// level by level and re-include only the module entry points.
const MODULE_ENTRY_ONLY = [
  '@/server/modules/*/*',
  '!@/server/modules/*/service',
  '!@/server/modules/*/schema',
];
// Auth helpers pages/actions may call: session, dashboard tenant context, tenantAction wrapper,
// the pure RBAC policy (to choose what to render) and clientIp (rate-limit key for actions).
const AUTH_HELPERS_ONLY = [
  '@/server/auth/*',
  '!@/server/auth/session',
  '!@/server/auth/tenant-context',
  '!@/server/auth/tenant-action',
  '!@/server/auth/policy',
  '!@/server/auth/client-ip',
];
const NO_PARENT_RELATIVE = {
  group: ['../*', '../**'],
  message:
    'Use the "@/..." alias for imports outside the current folder (keeps layer rules enforceable).',
};

// Luxon is wrapped by src/lib/time.ts only (ADR-0004), so the library can be swapped there.
const LUXON_ONLY_IN_TIME = {
  name: 'luxon',
  message: 'Use @/lib/time; Luxon is wrapped there only (ADR-0004).',
};

/**
 * @param {{ group: string[]; message: string }[]} patterns
 * @param {{ allowLuxon?: boolean }} [options]
 */
const restrict = (patterns, { allowLuxon = false } = {}) => ({
  'no-restricted-imports': [
    'error',
    {
      paths: allowLuxon ? [] : [LUXON_ONLY_IN_TIME],
      patterns: [NO_PARENT_RELATIVE, ...patterns],
    },
  ],
});

// Pure domain code (architecture.md sections 3 and 10.1): no I/O and no runtime config. It gets
// BookingPolicy, the clock value and data as parameters; `import type` is fine.
const PURE_DOMAIN_FILES = [
  'src/server/modules/**/slots.ts',
  'src/server/modules/**/appointment-state.ts',
  'src/server/modules/availability/types.ts',
  'src/server/modules/schedule/validation.ts',
  'src/lib/time.ts',
];
const pureDomainMsg =
  'Pure domain code takes BookingPolicy/data as parameters: only `import type` from server/config, server/db or server/adapters (architecture.md 10.1).';

const dateFormatMsg =
  'Format dates only through formatInZone in @/lib/time (fixed th-TH Buddhist locale, ADR-0004). Numbers/money: Intl.NumberFormat.';

const dbOnlyInModulesMsg =
  'Only server/modules/** and server/jobs/** may import server/db (architecture.md section 3).';
const systemMsg =
  'server/db/system bypasses RLS. Allowed only in server/auth/**, server/modules/tenants/lookup.ts, server/jobs/**, app/api/webhooks/** (architecture.md section 3).';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  globalIgnores(['.next/**', 'node_modules/**', 'coverage/**', 'drizzle/**', 'next-env.d.ts']),

  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
    },
  },

  // Everywhere (src, scripts, tests): no Luxon outside lib/time.ts and no ad-hoc date formatting.
  {
    files: ['**/*.{ts,tsx,mts}'],
    rules: {
      'no-restricted-imports': ['error', { paths: [LUXON_ONLY_IN_TIME] }],
      'no-restricted-properties': [
        'error',
        { object: 'Intl', property: 'DateTimeFormat', message: dateFormatMsg },
        { property: 'toLocaleDateString', message: dateFormatMsg },
        { property: 'toLocaleTimeString', message: dateFormatMsg },
        { property: 'toLocaleString', message: dateFormatMsg },
      ],
    },
  },

  // Default for all source: no DB access at all.
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: restrict([{ group: DB_ANY, message: dbOnlyInModulesMsg }]),
  },

  // UI layer: only module services and Zod schemas, plus the auth helpers that build the
  // request context (session, requireTenantContext, tenantAction).
  {
    files: ['src/app/**/*.{ts,tsx}'],
    rules: restrict([
      {
        group: [
          '@/server/*',
          '!@/server/modules',
          '!@/server/auth',
          ...MODULE_ENTRY_ONLY,
          ...AUTH_HELPERS_ONLY,
        ],
        message:
          'app/** may import only server/modules/*/{service,schema} and server/auth/{session,tenant-context,tenant-action,policy,client-ip} (architecture.md section 3).',
      },
    ]),
  },

  // The Auth.js route handler mounts the auth config.
  {
    files: ['src/app/api/auth/**/*.{ts,tsx}'],
    rules: restrict([
      {
        group: [
          '@/server/*',
          '!@/server/modules',
          '!@/server/auth',
          ...MODULE_ENTRY_ONLY,
          ...AUTH_HELPERS_ONLY,
          '!@/server/auth/config',
        ],
        message: 'The Auth.js route may import server/auth/config and the usual app/** entries.',
      },
    ]),
  },

  // Payment webhook handlers are on the system-client allowlist.
  {
    files: ['src/app/api/webhooks/**/*.{ts,tsx}'],
    rules: restrict([
      {
        group: [
          '@/server/*',
          '!@/server/modules',
          '!@/server/db',
          ...MODULE_ENTRY_ONLY,
          '@/server/db/*',
          '!@/server/db/system',
          '!@/server/db/schema',
        ],
        message: 'Webhook handlers may use services, Zod schemas and the system client only.',
      },
    ]),
  },

  // Services may use withTenant, schema and errors; not the raw app client or the system client.
  {
    files: ['src/server/modules/**/*.ts'],
    rules: restrict([
      { group: DB_SYSTEM, message: systemMsg },
      {
        group: ['@/server/db/client', '@/server/db/connection'],
        message: 'Services reach business data only through withTenant (@/server/db/tenant).',
      },
    ]),
  },
  // System-client allowlist inside modules: signup writes and invitation acceptance (no tenant
  // context yet, app_rw cannot insert tenants/users) and rate-limit counters (SYS table).
  {
    files: [
      'src/server/modules/tenants/registration.ts',
      'src/server/modules/auth/rate-limit.ts',
      'src/server/modules/memberships/acceptance.ts',
    ],
    rules: restrict([
      {
        group: ['@/server/db/client'],
        message: 'Use the system client here; tenant data goes through withTenant.',
      },
    ]),
  },
  {
    files: [
      'src/server/modules/tenants/lookup.ts',
      'src/server/jobs/**/*.ts',
      'src/server/db/**/*.ts',
    ],
    rules: restrict([]),
  },

  // Auth works before a tenant is known: system client + schema, not the app_rw client.
  {
    files: ['src/server/auth/**/*.ts'],
    rules: restrict([
      {
        group: ['@/server/db/client', '@/server/db/tenant'],
        message: 'server/auth uses the system client; tenant data goes through a module service.',
      },
    ]),
  },

  // The single time module may use Luxon and Intl.DateTimeFormat.
  {
    files: ['src/lib/time.ts'],
    rules: {
      ...restrict([{ group: DB_ANY, message: dbOnlyInModulesMsg }], { allowLuxon: true }),
      'no-restricted-properties': 'off',
    },
  },

  // Pure domain: runtime imports of config/db/adapters are errors, type imports are allowed.
  {
    files: PURE_DOMAIN_FILES,
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/server/config', '@/server/config/**', ...DB_ANY, '@/server/adapters/**'],
              allowTypeImports: true,
              message: pureDomainMsg,
            },
          ],
        },
      ],
    },
  },
]);
