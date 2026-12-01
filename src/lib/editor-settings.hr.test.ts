// Settings → Divisor (owner decision 2026-12-01: prose ornaments default
// calm; the decorative gradient rule is opt-in).
import { describe, it, expect } from 'vitest';
import { DEFAULT_SETTINGS, sanitizeSettings, HR_STYLES } from './editor-settings.ts';

describe('hr style setting', () => {
  it('defaults to the calm line', () => {
    expect(DEFAULT_SETTINGS.hrStyle).toBe('line');
    expect(sanitizeSettings({}).hrStyle).toBe('line');
  });
  it('keeps valid values and drops junk', () => {
    for (const v of HR_STYLES) expect(sanitizeSettings({ hrStyle: v }).hrStyle).toBe(v);
    for (const bad of ['Gradient', 'glow', 1, null, {}]) expect(sanitizeSettings({ hrStyle: bad }).hrStyle).toBe('line');
  });
  it('app.css: one --md-hr token, hairline by default, gradient only under data-hr', async () => {
    const fs = (await import(/* @vite-ignore */ 'node:' + 'fs')) as { readFileSync(p: string, enc: string): string };
    const proc = (globalThis as unknown as { process: { cwd(): string } }).process;
    const css = fs.readFileSync(`${proc.cwd()}/src/app.css`, 'utf8');
    expect(css).toMatch(/:root \{ --md-hr: linear-gradient\(var\(--hairline-strong\), var\(--hairline-strong\)\); \}/);
    expect(css).toContain(":root[data-hr='gradient'] { --md-hr: linear-gradient(to right,");
    const hr = css.slice(css.indexOf('.md-body hr {'), css.indexOf('}', css.indexOf('.md-body hr {')));
    expect(hr).toContain('background: var(--md-hr);');
    expect(css).toContain('.cm-line.cm-lp-hr { background: var(--md-hr) center / 100% 1px no-repeat; }');
  });
});
