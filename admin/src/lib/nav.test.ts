import { describe, expect, it } from 'vitest';
import { GOTO, NAV, currentItem, shown } from './nav.ts';

describe('rail (nav)', () => {
	const trust = NAV.find((n) => n.id === 'trust')!;

	it('hides a newer-wave page until the server answers its route', () => {
		expect(shown(trust, { trust: false, webhooks: false })).toBe(false);
		expect(shown(trust, null)).toBe(false);
		expect(shown(trust, { trust: true, webhooks: false })).toBe(true);
		expect(shown(NAV[0], null)).toBe(true);
	});

	it('gives the trust page no `g` key until SPEC-KEYMAP allocates one', () => {
		expect(trust.key).toBeUndefined();
		expect(GOTO.some((g) => g.id === 'trust')).toBe(false);
		expect(new Set(GOTO.map((g) => g.key)).size).toBe(GOTO.length);
	});

	it('lights the most specific item', () => {
		expect(currentItem('/federacoes/confianca')?.id).toBe('trust');
		expect(currentItem('/federacoes')?.id).toBe('federations');
		expect(currentItem('/cofres/abc')?.id).toBe('vaults');
		expect(currentItem('/')?.id).toBe('overview');
	});
});
