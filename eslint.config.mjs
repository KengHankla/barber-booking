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

/** @param {{ group: string[]; message: string }[]} patterns */
const restrict = (patterns) => ({
  'no-restricted-imports': ['error', { patterns: [NO_PARENT_RELATIVE, ...patterns] }],
});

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
]);
