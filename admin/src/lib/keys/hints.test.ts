import { describe, expect, it } from 'vitest';
import { filterHints, hintLabels } from './hints.ts';

describe('hint labels', () => {
	it('uses single letters while they suffice, then one fixed length', () => {
		expect(hintLabels(3)).toEqual(['a', 's', 'd']);
		expect(hintLabels(26).every((l) => l.length === 1)).toBe(true);
		const many = hintLabels(30);
		expect(new Set(many.map((l) => l.length))).toEqual(new Set([2]));
		expect(new Set(many).size).toBe(30);
	});
	it('never lets one label prefix another', () => {
		const ls = hintLabels(100);
		for (const a of ls) for (const b of ls) if (a !== b) expect(b.startsWith(a)).toBe(false);
	});
	it('narrows by the typed prefix and reports an exact hit', () => {
		const ls = hintLabels(30);
		const { live, hit } = filterHints(ls, ls[4][0]);
		expect(live.length).toBeGreaterThan(1);
		expect(hit).toBeNull();
		expect(filterHints(ls, ls[4]).hit).toBe(4);
	});
});
