import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * Finds every entry point a request can reach, so the matrix test fails when a new one is not
 * covered: Server Action modules (`'use server'` files), Route Handlers (`route.ts`) and pages
 * under the tenant dashboard.
 */

const ROOT = process.cwd();
const APP_DIR = join(ROOT, 'src', 'app');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const toRepoPath = (path: string) => relative(ROOT, path).split(sep).join('/');

const sourceFiles = () => walk(APP_DIR).filter((f) => /\.(ts|tsx)$/.test(f));

/** Files whose first statement is the 'use server' directive. */
export function findServerActionModules(): string[] {
  return sourceFiles()
    .filter((file) =>
      /^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*['"]use server['"]/.test(readFileSync(file, 'utf8')),
    )
    .map(toRepoPath)
    .sort();
}

export function findRouteHandlers(): string[] {
  return sourceFiles()
    .filter((file) => /[\\/]route\.(ts|tsx)$/.test(file))
    .map(toRepoPath)
    .sort();
}

/** Pages under /app/[tenantSlug]: each must resolve the context itself. */
export function findTenantPages(): { path: string; source: string }[] {
  return sourceFiles()
    .filter((file) => toRepoPath(file).startsWith('src/app/app/[tenantSlug]/'))
    .filter((file) => /[\\/]page\.tsx$/.test(file))
    .map((file) => ({ path: toRepoPath(file), source: readFileSync(file, 'utf8') }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

export function absolute(repoPath: string): string {
  return join(ROOT, repoPath);
}
