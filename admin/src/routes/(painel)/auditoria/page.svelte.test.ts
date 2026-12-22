// The audit log: a line opens in place, and the address can name the open one, so it also opens without JavaScript.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { user } from '../../../test/fake-api.ts';

const state = vi.hoisted(() => ({ page: { url: new URL('https://x.example/auditoria'), data: {} } }));
vi.mock('$app/state', () => state);
const { default: Page } = await import('./+page.svelte');

const row = (id: number) => ({ id, action: 'vault.create', payload: { slug: `livro-${id}` }, createdAt: '2026-12-20T12:00:00Z', userId: null, vaultId: null, ip: '192.0.2.10', userAgent: null, subject: null, by: String((user() as { id: string }).id), credential: null });
let app: Record<string, unknown> | null = null;
afterEach(() => {
	if (app) unmount(app);
	app = null;
	document.body.innerHTML = '';
});
function show(path: string) {
	state.page.url = new URL(path, 'https://x.example');
	const data = {
		entries: [row(9), row(8)], names: { people: {}, books: {} }, more: false, next: null, query: 'escopo=admin', search: '', suggestions: [], userLabel: null, vaultLabel: null, unknown: [], invalid: [],
		filters: { scope: 'admin', user: '', vault: '', action: '', from: '', to: '' }
	};
	app = mount(Page, { target: document.body, props: { data: data as never, params: {} as never, form: null as never } });
	flushSync();
}
const lines = () => [...document.querySelectorAll<HTMLAnchorElement>('a[data-open]')];
const open = () => [...document.querySelectorAll('[id^="line-"]')].map((e) => e.id);
const click = (el: Element, init: MouseEventInit = {}) => {
	const e = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });
	el.dispatchEvent(e);
	flushSync();
	return e;
};

describe('?linha=', () => {
	it('the address opens its line as the page is rendered, and that line then links to closing it', () => {
		show('/auditoria?escopo=admin&linha=8');
		expect(open()).toEqual(['line-8']);
		expect(document.getElementById('line-8')!.textContent).toContain('192.0.2.10');
		expect(lines().map((a) => [a.getAttribute('aria-expanded'), a.getAttribute('href')])).toEqual([
			['false', '/auditoria?escopo=admin&linha=9#line-9'],
			['true', '/auditoria?escopo=admin']
		]);
	});
	it('a line that is not on this page opens nothing', () => {
		show('/auditoria?linha=%3Cb%3E');
		expect(open()).toEqual([]);
	});
	it('a plain click opens one line at a time in place; with a modifier the link is followed', () => {
		show('/auditoria');
		expect(click(lines()[0]).defaultPrevented).toBe(true);
		expect(open()).toEqual(['line-9']);
		click(lines()[1]);
		expect(open()).toEqual(['line-8']);
		click(lines()[0], { metaKey: true });
		expect(open()).toEqual(['line-8']);
		click(lines()[1]);
		expect(open()).toEqual([]);
	});
});
