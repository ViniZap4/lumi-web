import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AA, ratio } from '../../scripts/contrast.mjs';

// LUMI-92: every text-bearing token reaches AA on every surface, in all 12 themes (+ the built-in dark/light).
const css = readFileSync(new URL('./theme.css', import.meta.url), 'utf8') + readFileSync(new URL('./themes.gen.css', import.meta.url), 'utf8');
const blocks = [...css.matchAll(/(:root[^{]*)\{([^}]*--color-primary: #[^}]*)\}/g)].map((m) => {
	const t: Record<string, string> = {};
	for (const d of m[2].matchAll(/--color-([a-z0-9-]+): (#[0-9a-f]{6});/g)) t[d[1]] = d[2];
	return { name: m[1].trim(), t };
});
const fg = ['text', 'text-2', 'text-dim', 'primary', 'secondary', 'accent', 'error', 'warning', 'success', 'info', 'muted'];
const bg = ['background', 'surface', 'surface-2', 'selected-bg'];

describe('theme contrast (AA)', () => {
	it('finds every theme block', () => expect(blocks.length).toBeGreaterThanOrEqual(13));
	for (const b of blocks) {
		it(b.name, () => {
			for (const f of fg) for (const g of bg) expect(ratio(b.t[f], b.t[g]), `${f} on ${g}`).toBeGreaterThanOrEqual(AA);
			expect(ratio(b.t['on-primary'], b.t.primary), 'on-primary').toBeGreaterThanOrEqual(AA);
		});
	}
});
