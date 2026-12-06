// Catalog parity: every pt-BR catalog (catalog/<ns>.ts) has an English twin (catalog/<ns>.en.ts) with exactly the same
// keys, no empty value and the same `{param}` names. The types already reject missing keys (`satisfies Catalog<…>`);
// this catches the rest, and that the bundle registers every namespace.
import { describe, expect, it } from 'vitest';
import { loadBundle, pt } from './index.ts';

const ptMods = import.meta.glob<{ messages: unknown }>(['./catalog/*.ts', '!./catalog/*.en.ts'], { eager: true });
const enMods = import.meta.glob<{ default: unknown }>('./catalog/*.en.ts', { eager: true });

const nameOf = (p: string) => /\/([^/]+?)(\.en)?\.ts$/.exec(p)![1];
const params = (s: string) =>
	[...s.matchAll(/\{(\w+)\}/g)]
		.map((m) => m[1])
		.sort()
		.join(',');

function walk(a: unknown, b: unknown, path: string, out: string[]): void {
	if (typeof a === 'string') {
		if (typeof b !== 'string') return void out.push(`${path}: not a string in en`);
		if (!a.trim()) out.push(`${path}: empty in pt-BR`);
		if (!b.trim()) out.push(`${path}: empty in en`);
		if (params(a) !== params(b)) out.push(`${path}: params differ (${params(a)} vs ${params(b)})`);
		return;
	}
	if (a && typeof a === 'object') {
		if (!b || typeof b !== 'object') return void out.push(`${path}: missing in en`);
		if ('other' in a) {
			// Plural categories differ per language: each form must be non-empty and `other` must exist in both.
			for (const [k, v] of [...Object.entries(a), ...Object.entries(b)]) {
				if (typeof v !== 'string' || !v.trim()) out.push(`${path}.${k}: empty plural form`);
			}
			if (!('other' in b)) out.push(`${path}: en plural lacks "other"`);
			return;
		}
		const ka = Object.keys(a).sort();
		const kb = Object.keys(b).sort();
		for (const k of ka) if (!kb.includes(k)) out.push(`${path}.${k}: missing in en`);
		for (const k of kb) if (!ka.includes(k)) out.push(`${path}.${k}: extra in en`);
		for (const k of ka) if (kb.includes(k)) walk((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`, out);
	}
}

describe('i18n catalogs', () => {
	const ptNames = Object.keys(ptMods).map(nameOf).sort();
	const enNames = Object.keys(enMods).map(nameOf).sort();

	it('every namespace has both catalogs and is registered in the bundle', () => {
		expect(enNames).toEqual(ptNames);
		expect(Object.keys(pt).sort()).toEqual(ptNames);
		expect(ptNames).toContain('common');
	});

	for (const [p, mod] of Object.entries(ptMods)) {
		const name = nameOf(p);
		it(`${name}: same keys, no empty values`, () => {
			const out: string[] = [];
			const other = Object.entries(enMods).find(([q]) => nameOf(q) === name)?.[1];
			walk(mod.messages, other?.default, name, out);
			expect(out).toEqual([]);
		});
	}

	it('loads the English bundle lazily and keeps pt-BR as the source', async () => {
		const en = await loadBundle('en');
		expect(en.common.action.cancel).toBe('Cancel');
		expect((await loadBundle('pt-BR')).common.action.cancel).toBe('Cancelar');
	});
});
