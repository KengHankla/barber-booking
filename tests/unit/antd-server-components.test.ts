import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const SOURCE_ROOT = path.join(ROOT, 'src');
const ANTD_IMPORT = /\bfrom\s*['"]antd(?:\/[^'"]*)?['"]/;
const JSX_MEMBER = /<([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)\b/;

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(file);
    return entry.isFile() && file.endsWith('.tsx') ? [file] : [];
  });
}

function serverAntdSubcomponent(code: string): string | null {
  if (!ANTD_IMPORT.test(code) || /^\s*['"]use client['"];?/m.test(code)) return null;
  const match = JSX_MEMBER.exec(code);
  return match ? `<${match[1]}.${match[2]}>` : null;
}

describe('antd sub-components in Server Components', () => {
  it('finds antd JSX member tags in Server Components', () => {
    expect(serverAntdSubcomponent("import { Typography } from 'antd';\n<Typography.Title />")).toBe(
      '<Typography.Title>',
    );
  });

  it('ignores Client Components and ordinary HTML tags', () => {
    expect(
      serverAntdSubcomponent(
        "'use client';\nimport { Typography } from 'antd';\n<Typography.Title />",
      ),
    ).toBeNull();
    expect(serverAntdSubcomponent("import { Typography } from 'antd';\n<h1 />")).toBeNull();
  });

  it('keeps the source tree free of antd sub-components in Server Components', () => {
    const violations = sourceFiles(SOURCE_ROOT).flatMap((file) => {
      const component = serverAntdSubcomponent(readFileSync(file, 'utf8'));
      return component ? [`${path.relative(ROOT, file)}: ${component}`] : [];
    });

    expect(violations).toEqual([]);
  });
});
