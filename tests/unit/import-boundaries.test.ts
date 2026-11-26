import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/**
 * Proves the dependency rules of docs/architecture.md section 3 are enforced by ESLint.
 * Lints a one-line import as if it lived at `filePath` (the file does not need to exist).
 */
const eslint = new ESLint();

async function restrictedImportErrors(filePath: string, specifier: string): Promise<number> {
  const [result] = await eslint.lintText(`import * as m from '${specifier}';\nexport { m };\n`, {
    filePath,
  });
  return result!.messages.filter((msg) => msg.ruleId === 'no-restricted-imports').length;
}

const cases: Array<[file: string, specifier: string, allowed: boolean]> = [
  // UI layer
  ['src/app/page.tsx', '@/server/db/client', false],
  ['src/app/page.tsx', '@/server/db/system', false],
  ['src/app/page.tsx', '@/server/modules/tenants/queries', false],
  ['src/app/page.tsx', '@/server/modules/tenants/service', true],
  ['src/app/page.tsx', '@/server/modules/tenants/schema', true],
  ['src/app/page.tsx', '../lib/env', false],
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
  ['src/server/jobs/tick.ts', '@/server/db/system', true],
  // auth: system client yes, tenant client no
  ['src/server/auth/config.ts', '@/server/db/system', true],
  ['src/server/auth/config.ts', '@/server/db/tenant', false],
  // everything else: no DB
  ['src/lib/links.ts', '@/server/db/client', false],
  ['src/server/adapters/clock.ts', '@/server/db/system', false],
];

describe('import boundaries (architecture.md section 3)', () => {
  it.each(cases)('%s importing %s -> allowed=%s', async (file, specifier, allowed) => {
    const errors = await restrictedImportErrors(file, specifier);
    expect(errors === 0).toBe(allowed);
  });
});
