import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(process.cwd());

function importGraph(file: string, visited = new Set<string>()): Set<string> {
  const absolute = resolve(file);
  if (visited.has(absolute)) return visited;
  visited.add(absolute);
  const source = readFileSync(absolute, 'utf8');
  for (const [, specifier] of source.matchAll(/(?:from\s*|import\s*)['"]([^'"]+)['"]/g)) {
    if (!specifier) continue;
    if (specifier === 'luxon' || specifier.startsWith('luxon/')) visited.add('luxon');
    const target = specifier.startsWith('@/')
      ? resolve(root, 'src', specifier.slice(2))
      : specifier.startsWith('.')
        ? resolve(dirname(absolute), specifier)
        : undefined;
    if (!target) continue;
    const candidate = ['.ts', '.tsx']
      .map((extension) => `${target}${extension}`)
      .find((path) => {
        try {
          readFileSync(path);
          return true;
        } catch {
          return false;
        }
      });
    if (candidate) importGraph(candidate, visited);
  }
  return visited;
}

describe('public booking client import graph', () => {
  it('does not include Luxon', () => {
    expect(importGraph(resolve(root, 'src/app/[slug]/public-booking.tsx'))).not.toContain('luxon');
  });
});
