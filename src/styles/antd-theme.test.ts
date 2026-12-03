import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { antdTheme, designTokens, tokenCssVar } from './antd-theme';

/** Reads `--name: value;` pairs from the first `:root` block of tokens.css. */
function cssTokens(): Map<string, string> {
  const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');
  const root = /:root\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? '';
  const pairs = [...root.matchAll(/(--[\w-]+):\s*([^;]+);/g)];
  return new Map(pairs.map(([, name, value]) => [name!, value!.trim().toLowerCase()]));
}

describe('antd theme mirrors tokens.css (ADR-0008)', () => {
  const css = cssTokens();

  it.each(Object.entries(tokenCssVar))('%s equals %s', (key, cssVar) => {
    expect(css.get(cssVar)).toBe(designTokens[key as keyof typeof designTokens]);
  });

  it('uses the brand colour, the token font stack and 44px touch targets', () => {
    expect(antdTheme.token?.colorPrimary).toBe(css.get('--color-primary-600'));
    expect(antdTheme.token?.fontFamily).toBe('var(--font-sans)');
    expect(antdTheme.token?.controlHeight).toBeGreaterThanOrEqual(44);
  });
});
