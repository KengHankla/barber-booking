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
    for (const dependency of ['luxon', 'antd', 'dayjs']) {
      if (specifier === dependency || specifier.startsWith(`${dependency}/`))
        visited.add(dependency);
    }
    const target = specifier.startsWith('@/')
      ? resolve(root, 'src', specifier.slice(2))
      : specifier.startsWith('.')
        ? resolve(dirname(absolute), specifier)
        : undefined;
    if (!target) continue;
    const candidate = ['.ts', '.tsx', '/index.ts', '/index.tsx']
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
  it.each(['public-booking.tsx', '_components/copy-reference.tsx'])(
    '%s excludes heavy dependencies',
    (entry) => {
      const graph = importGraph(resolve(root, 'src/app/[slug]', entry));
      for (const dependency of ['luxon', 'antd', 'dayjs']) expect(graph).not.toContain(dependency);
    },
  );
});
