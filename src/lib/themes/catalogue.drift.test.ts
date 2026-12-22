// The generated theme files equal what scripts/gen-themes.mjs makes of
// lumi-spec's themes/catalog.json. Regenerate with
// `node scripts/gen-themes.mjs`. Skips when spec/ is absent.
import { describe, expect, it } from 'vitest';
import { build } from '../../../scripts/gen-themes.mjs';

const spec = {
  ...(import.meta.glob('/spec/themes/{catalog.json,CREDITS.md,LICENSES.md}', { query: '?raw', eager: true, import: 'default' }) as Record<string, string>),
  ...(import.meta.glob('../../../../spec/themes/{catalog.json,CREDITS.md,LICENSES.md}', { query: '?raw', eager: true, import: 'default' }) as Record<string, string>),
};
const file = (name: string): string => Object.entries(spec).find(([p]) => p.endsWith('/' + name))?.[1] ?? '';

describe.skipIf(!file('catalog.json'))('theme catalogue drift (lumi-spec themes/)', () => {
  it('the generated files are current', async () => {
    const fs = (await import(/* @vite-ignore */ 'node:' + 'fs')) as { readFileSync(p: string, enc: string): string };
    const proc = (globalThis as unknown as { process: { cwd(): string } }).process;
    const made = build({ catalog: file('catalog.json'), credits: file('CREDITS.md'), licenses: file('LICENSES.md') });
    expect(Object.keys(made)).toHaveLength(6);
    for (const [name, text] of Object.entries(made)) {
      expect(fs.readFileSync(`${proc.cwd()}/${name}`, 'utf8') === text, `${name}: run node scripts/gen-themes.mjs`).toBe(true);
    }
  });
});
