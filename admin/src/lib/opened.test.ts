import { describe, expect, it } from 'vitest';
import { lineHref, openedIn, plainClick } from './opened.ts';

describe('?linha= (a line that opens in place)', () => {
	const at = new URL('https://x.example/auditoria?escopo=admin&linha=7');
	it('reads the open line from the address', () => {
		expect(openedIn(at)).toBe('7');
		expect(openedIn(new URL('https://x.example/auditoria'))).toBeNull();
	});
	it('keeps the rest of the address, opens another line, and closes the open one', () => {
		expect(lineHref(at, '8', false)).toBe('/auditoria?escopo=admin&linha=8#line-8');
		expect(lineHref(at, '7', true)).toBe('/auditoria?escopo=admin');
		expect(lineHref(new URL('https://x.example/auditoria?linha=7'), '7', true)).toBe('/auditoria');
	});
	it('a click with a modifier stays a link', () => {
		const click = (o = {}) => ({ ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...o }) as MouseEvent;
		expect(plainClick(click())).toBe(true);
		expect(plainClick(click({ metaKey: true }))).toBe(false);
	});
});
