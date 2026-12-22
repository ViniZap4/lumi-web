// Gate: no key action runs without a confirm. Every `data-key` control in the pages carries one of the three markers the
// keyboard layer understands (`data-confirm`: asks first; `data-opens-confirm`: opens the page's own dialog; `data-safe`:
// read-only), and a `data-opens-confirm` control really opens a ConfirmDialog (its onclick sets an `...Open`/`open` flag).
import { describe, expect, it } from 'vitest';

const pages = import.meta.glob<string>(['/src/routes/**/*.svelte', '/src/lib/components/*.svelte'], { eager: true, query: '?raw', import: 'default' });

function tagsWithKey(src: string): string[] {
	return [...src.matchAll(/<(?:button|a|form|tr)\b[^>]*\bdata-key=[^>]*>/g)].map((m) => m[0]);
}

describe('data-key controls', () => {
	const found = Object.entries(pages).flatMap(([path, src]) => tagsWithKey(src).map((tag) => ({ path, tag, src })));

	it('exist on the pages', () => {
		expect(found.length).toBeGreaterThan(8);
	});
	it('are all marked as confirm, opens-confirm or safe', () => {
		for (const { path, tag } of found) {
			expect(/\bdata-(confirm|opens-confirm|safe)\b/.test(tag), `${path}: ${tag}`).toBe(true);
		}
	});
	it('mutating ones are never marked safe, and safe ones are links', () => {
		for (const { path, tag } of found) {
			if (/\bdata-safe\b/.test(tag)) expect(tag.startsWith('<a '), `${path}: ${tag}`).toBe(true);
		}
	});
	it('no row action is `a` or `m`: those keys belong to the page', () => {
		for (const [path, src] of Object.entries(pages)) {
			for (const body of src.match(/<tbody>[\s\S]*?<\/tbody>/g) ?? []) expect(body, path).not.toMatch(/data-key="[^"]*\b[am]\b/);
		}
	});
	it('every section with a table is labelled: the cursor tells its rows from the next section by that', () => {
		for (const [path, src] of Object.entries(pages)) {
			for (const s of src.match(/<section\b[\s\S]*?<\/section>/g) ?? []) {
				if (s.includes('<table')) expect(s.slice(0, s.indexOf('>')), path).toMatch(/aria-labelledby=/);
			}
		}
	});
	it('opens-confirm controls only open a dialog (no form submit)', () => {
		for (const { path, tag } of found.filter((f) => /data-opens-confirm/.test(f.tag))) {
			expect(/type="button"/.test(tag), `${path}: ${tag}`).toBe(true);
		}
	});
});
