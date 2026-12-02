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

// Ant Design is for the dashboard (/app/*) and auth pages only (ADR-0008): the public booking
// page must stay light on mobile. Allowed in src/app/app/**, src/app/(auth)/**, src/components/**
// (except src/components/public/**) and src/styles/antd-theme.ts.
const ANTD_ONLY_IN_DASHBOARD = {
  group: ['antd', 'antd/**', '@ant-design/**'],
  message:
    'antd is for /app/* and auth pages only (ADR-0008); the public booking page uses plain components (src/components/public).',
};
// Dayjs (antd's date library) is bridged in one folder; people-facing dates use @/lib/time.
const DAYJS_ONLY_IN_DATE_BRIDGE = {
  group: ['dayjs', 'dayjs/**'],
  message:
    'Use LocalDatePicker / local-date-value in @/components/admin/date; format dates with @/lib/time (ADR-0004, ADR-0008).',
};

/**
 * @param {{ group: string[]; message: string }[]} patterns
 * @param {{ allowLuxon?: boolean; allowAntd?: boolean; allowDayjs?: boolean }} [options]
 */
const restrict = (
  patterns,
  { allowLuxon = false, allowAntd = false, allowDayjs = false } = {},
) => ({
  'no-restricted-imports': [
    'error',
    {
      paths: allowLuxon ? [] : [LUXON_ONLY_IN_TIME],
      patterns: [
        NO_PARENT_RELATIVE,
        ...(allowAntd ? [] : [ANTD_ONLY_IN_DASHBOARD]),
        ...(allowDayjs ? [] : [DAYJS_ONLY_IN_DATE_BRIDGE]),
        ...patterns,
      ],
    },
  ],
});

// app/** may import only module entry points and the request-context auth helpers.
const APP_LAYER = {
  group: [
    '@/server/*',
    '!@/server/modules',
    '!@/server/auth',
    ...MODULE_ENTRY_ONLY,
    ...AUTH_HELPERS_ONLY,
  ],
  message:
    'app/** may import only server/modules/*/{service,schema} and server/auth/{session,tenant-context,tenant-action,policy,client-ip} (architecture.md section 3).',
};

// Dashboard and auth route folders (antd allowed).
const DASHBOARD_ROUTES = ['src/app/app/**/*.{ts,tsx}', 'src/app/(auth)/**/*.{ts,tsx}'];
// Public pages live in top-level dynamic segments (src/app/[slug]/..., T2.10). `[[]` is a glob
// character class matching a literal "[" (a bare "[slug]" would be a class matching one letter).
const PUBLIC_ROUTES = ['src/app/[[]*/**/*.{ts,tsx}'];
const PUBLIC_COMPONENTS_ONLY = {
  group: ['@/components/*', '!@/components/public'],
  message:
    'The public booking page may import only @/components/public/** (dashboard components pull in antd, ADR-0008).',
};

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
      'no-restricted-imports': [
        'error',
        {
          paths: [LUXON_ONLY_IN_TIME],
          patterns: [ANTD_ONLY_IN_DASHBOARD, DAYJS_ONLY_IN_DATE_BRIDGE],
        },
      ],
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
  // Shared components: antd allowed (dashboard), except the public-page components.
  {
    files: ['src/components/**/*.{ts,tsx}', 'src/styles/antd-theme.ts'],
    rules: restrict([{ group: DB_ANY, message: dbOnlyInModulesMsg }], { allowAntd: true }),
  },
  {
    files: ['src/components/public/**/*.{ts,tsx}'],
    rules: restrict([{ group: DB_ANY, message: dbOnlyInModulesMsg }]),
  },
  // The Dayjs bridge for antd date pickers (ADR-0008).
  {
    files: ['src/components/admin/date/**/*.{ts,tsx}'],
    rules: restrict([{ group: DB_ANY, message: dbOnlyInModulesMsg }], {
      allowAntd: true,
      allowDayjs: true,
    }),
  },

  // UI layer: only module services and Zod schemas, plus the auth helpers that build the
  // request context (session, requireTenantContext, tenantAction). No antd by default.
  {
    files: ['src/app/**/*.{ts,tsx}'],
    rules: restrict([APP_LAYER]),
  },
  // Dashboard and auth pages may use antd (ADR-0008).
  {
    files: DASHBOARD_ROUTES,
    rules: restrict([APP_LAYER], { allowAntd: true }),
  },
  // Public booking pages: no antd, and only the light public components.
  {
    files: PUBLIC_ROUTES,
    rules: restrict([APP_LAYER, PUBLIC_COMPONENTS_ONLY]),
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
  {
    files: ['src/lib/time/format.ts'],
    rules: { 'no-restricted-properties': 'off' },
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
