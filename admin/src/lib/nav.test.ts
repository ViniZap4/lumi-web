import { describe, expect, it } from 'vitest';
import { GOTO, NAV, SECTIONS, areaOf, currentItem, nextTab, shown, tabsOf } from './nav.ts';

const none = { trust: false, webhooks: false, requests: false };
const all = { trust: true, webhooks: true, requests: true };

describe('rail (nav)', () => {
	const trust = NAV.find((n) => n.id === 'trust')!;

	it('has six entries, each opening its first tab', () => {
		expect(SECTIONS.map((s) => [s.id, ...s.items.map((n) => n.id)])).toEqual([
			['overview', 'overview'],
			['people', 'users', 'groups', 'sessions'],
			['books', 'vaults', 'access', 'invites'],
			['organization', 'org'],
			['entry', 'policies', 'providers', 'requests'],
			['server', 'audit', 'federations', 'trust', 'webhooks', 'tokens']
		]);
		for (const s of SECTIONS) expect(shown(s.items[0], null)).toBe(true);
	});

	it('hides a newer-wave page until the server answers its route', () => {
		expect(shown(trust, none)).toBe(false);
		expect(shown(trust, null)).toBe(false);
		expect(shown(trust, { ...none, trust: true })).toBe(true);
		expect(shown(NAV[0], null)).toBe(true);
	});

	it('gives the trust page no `g` key until SPEC-KEYMAP allocates one', () => {
		expect(trust.key).toBeUndefined();
		expect(GOTO.some((g) => g.id === 'trust')).toBe(false);
		expect(new Set(GOTO.map((g) => g.key)).size).toBe(GOTO.length);
	});

	it('lights the most specific item, and its entry on a detail page', () => {
		expect(currentItem('/federacoes/confianca')?.id).toBe('trust');
		expect(currentItem('/federacoes')?.id).toBe('federations');
		expect(currentItem('/cofres/abc')?.id).toBe('vaults');
		expect(currentItem('/')?.id).toBe('overview');
		expect(areaOf('/grupos/abc')?.id).toBe('people');
		expect(areaOf('/nada')).toBeNull();
	});
});

describe('tabs ([ and ])', () => {
	it('wrap around and start from the lit tab of a detail page', () => {
		expect(nextTab('/usuarios', 1, none)?.id).toBe('groups');
		expect(nextTab('/usuarios', -1, none)?.id).toBe('sessions');
		expect(nextTab('/sessoes', 1, none)?.id).toBe('users');
		expect(nextTab('/usuarios/abc', 1, none)?.id).toBe('groups');
	});
	it('skip the pages this server does not have', () => {
		expect(tabsOf('/auditoria', none).map((n) => n.id)).toEqual(['audit', 'federations', 'tokens']);
		expect(nextTab('/federacoes', 1, none)?.id).toBe('tokens');
		expect(nextTab('/federacoes', 1, all)?.id).toBe('trust');
		// Opened by address on a server without it: the area's other pages are still one key away.
		expect(nextTab('/webhooks', 1, none)?.id).toBe('audit');
	});
	it('go nowhere in an area with one page', () => {
		expect(nextTab('/', 1, all)).toBeNull();
		expect(nextTab('/organizacao', -1, all)).toBeNull();
	});
});
