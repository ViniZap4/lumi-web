// The frame around every page: the menu at the side in its two states, the tooltip of what shows only an icon, the top bar.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { pt } from '#lib/i18n/index.ts';
import { ui } from '#lib/ui.svelte.ts';

const state = vi.hoisted(() => ({ page: { url: new URL('https://painel.example/usuarios'), data: {} }, navigating: { to: null } }));
vi.mock('$app/state', () => state);
vi.mock('$app/forms', () => ({ enhance: (form: HTMLFormElement, submit?: (i: unknown) => unknown) => {
	form.addEventListener('submit', (e) => {
		e.preventDefault();
		const submitter = (e as SubmitEvent).submitter as HTMLButtonElement;
		submit?.({ formData: new FormData(form, submitter), submitter });
	});
} }));
const { default: Rail } = await import('./Rail.svelte');
const { default: Tooltip } = await import('./Tooltip.svelte');
const { default: TopBar } = await import('./TopBar.svelte');

const apps: Record<string, unknown>[] = [];
/** How wide the words of a control are: 1 when the state hides them. */
let words = 1;
beforeEach(() => {
	words = 1;
	Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => words });
	Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get: () => document.body });
});
afterEach(() => {
	for (const app of apps.splice(0)) unmount(app);
	document.body.innerHTML = '';
	delete document.documentElement.dataset.rail;
	Reflect.deleteProperty(HTMLElement.prototype, 'offsetWidth');
	Reflect.deleteProperty(HTMLElement.prototype, 'offsetParent');
	ui.help = ui.palette = false;
	vi.useRealTimers();
});
const find = (s: string) => document.querySelector<HTMLElement>(s);
const tip = () => find('[role="tooltip"]');
const rail = () => {
	apps.push(mount(Rail, { target: document.body }), mount(Tooltip, { target: document.body }));
	flushSync();
};
const point = (el: Element, pointerType = 'mouse', wait = 0) => {
	el.dispatchEvent(Object.assign(new Event('pointerover', { bubbles: true }), { pointerType }));
	vi.advanceTimersByTime(wait);
	flushSync();
};
/** jsdom does not tell a focus that came from the keyboard. */
function keyFocus(el: HTMLElement) {
	const matches = Element.prototype.matches;
	const spy = vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, s: string) {
		return s === ':focus-visible' ? true : matches.call(this, s);
	});
	el.focus();
	flushSync();
	spy.mockRestore();
}
const people = () => find('aside nav a[href="/usuarios"]')!;

describe('the menu at the side', () => {
	it('has six named entries in three groups and marks where you are', () => {
		rail();
		expect([...document.querySelectorAll('nav .name')].map((x) => x.textContent)).toEqual(Object.values(pt.nav.sections));
		expect(document.querySelectorAll('nav .first')).toHaveLength(2);
		expect(people().getAttribute('aria-current')).toBe('page');
	});
	it('its button changes the state at once, and the focus goes to the one that undoes it', () => {
		rail();
		const [fold, unfold] = document.querySelectorAll<HTMLButtonElement>('[data-rail-toggle]');
		expect([fold, unfold].map((b) => [b.textContent!.trim(), b.getAttribute('aria-expanded')])).toEqual([[pt.common.rail.close, 'true'], [pt.common.rail.open, 'false']]);
		fold.focus();
		fold.click();
		expect(document.documentElement.dataset.rail).toBe('compact');
		expect(document.activeElement).toBe(unfold);
		unfold.click();
		expect(document.documentElement.dataset.rail).toBe('open');
		expect(document.activeElement).toBe(fold);
	});
});

describe('the tooltip', () => {
	it('comes after a while under the pointer, at once on a neighbour, and the pointer may go onto it', () => {
		vi.useFakeTimers();
		rail();
		point(people(), 'mouse', 399);
		expect(tip()).toBeNull();
		vi.advanceTimersByTime(1);
		flushSync();
		expect(tip()!.textContent).toBe(`${pt.nav.sections.people}g u`);
		// Nothing opens by itself.
		expect(document.documentElement.dataset.rail).toBeUndefined();
		point(find('aside nav a[href="/cofres"]')!, 'mouse', 0);
		expect(tip()!.textContent).toContain(pt.nav.sections.books);
		point(document.body);
		point(tip()!, 'mouse', 1000);
		expect(tip()).not.toBeNull();
		point(document.body, 'mouse', 120);
		expect(tip()).toBeNull();
	});
	it('comes at once with the focus of the keyboard; Esc closes only it, and the entry keeps its own name', () => {
		const outside = vi.fn();
		rail();
		keyFocus(people());
		expect(tip()).not.toBeNull();
		expect(people().querySelector('.name')!.textContent).toBe(pt.nav.sections.people);
		// It describes the entry by the key alone: the name would be said twice.
		expect(find(`#${people().getAttribute('aria-describedby')}`)!.textContent).toBe('g u');
		window.addEventListener('keydown', outside);
		const esc = () => people().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		esc();
		flushSync();
		expect(tip()).toBeNull();
		expect(people().hasAttribute('aria-describedby')).toBe(false);
		expect(outside).not.toHaveBeenCalled();
		expect(document.activeElement).toBe(people());
		esc();
		expect(outside).toHaveBeenCalledTimes(1);
		window.removeEventListener('keydown', outside);
	});
	it('is not for a finger, nor for what shows its words', () => {
		vi.useFakeTimers();
		rail();
		point(people(), 'touch', 1000);
		expect(tip()).toBeNull();
		words = 80;
		point(people(), 'mouse', 1000);
		expect(tip()).toBeNull();
	});
	it('a click closes it', () => {
		rail();
		keyFocus(people());
		document.body.click();
		flushSync();
		expect(tip()).toBeNull();
	});
});

describe('the top bar', () => {
	const server = { version: '1.2.3', startedAt: '2026-01-01T00:00:00Z', dbLatencyMs: 2, at: Date.parse('2026-01-03T00:00:00Z') };
	const bar = (over: Record<string, unknown> = {}) => {
		for (const app of apps.splice(0)) unmount(app);
		apps.push(mount(TopBar, { target: document.body, props: { org: 'Casa Aurora', features: { trust: false, webhooks: false, requests: false }, server, theme: 'auto', langPref: 'auto', token: { id: 'u1', name: 'painel', expiresAt: Date.now() + 3_600_000, kind: 'session', username: 'ana', displayName: 'Ana' }, ...over } as never }));
		flushSync();
	};
	const openIt = (id: string) => {
		const box = find(id) as HTMLDetailsElement;
		box.open = true;
		box.dispatchEvent(new Event('toggle'));
		return box;
	};
	const press = (key: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

	it('names the organization without a switch, and the server when there is none', () => {
		bar();
		expect(find('.org')!.textContent).toBe('Casa Aurora');
		expect(find('.org')!.closest('a, button, summary')).toBeNull();
		bar({ org: null });
		expect(find('.org')!.textContent).toBe('painel.example');
	});
	it('has the pages of the area, the current one marked; an area with one page only says its name', () => {
		bar();
		expect([...document.querySelectorAll('.pages a')].map((a) => a.textContent)).toEqual([pt.nav.items.users, pt.nav.items.groups, pt.nav.items.sessions]);
		expect(find('.pages [aria-current="page"]')!.textContent).toBe(pt.nav.items.users);
		state.page.url = new URL('https://painel.example/organizacao');
		bar();
		state.page.url = new URL('https://painel.example/usuarios');
		expect(find('.pages')!.textContent).toBe(pt.nav.sections.organization);
		expect(document.querySelectorAll('.pages a')).toHaveLength(0);
	});
	it('every button has a name of its own and no title; the version is in the menu of the server', () => {
		bar();
		const names = () => [...document.querySelectorAll('.bar :is(summary, .find)')].map((x) => x.getAttribute('aria-label'));
		expect(names()).toEqual([pt.common.a11y.commands, `${pt.common.server.title} painel.example: ${pt.common.server.on}`, pt.common.appearance.open, 'Conta de Ana']);
		expect(document.querySelectorAll('.bar [title]')).toHaveLength(0);
		expect(find('.server .facts')!.textContent).toContain('1.2.3');
		bar({ server: null });
		expect(names()[1]).toContain(pt.common.server.silent);
		expect(find('.server .facts')!.textContent).not.toContain('1.2.3');
	});
	it('the menu of the account: j and k move, the theme opens from it, Esc gives the focus back', () => {
		bar();
		openIt('#account');
		expect((document.activeElement as HTMLAnchorElement).pathname).toBe('/usuarios/u1');
		press('j');
		expect(document.activeElement!.textContent).toContain(pt.common.appearance.open);
		// A link, so it leads somewhere before the script is there.
		expect((document.activeElement as HTMLAnchorElement).pathname).toBe('/aparencia');
		(document.activeElement as HTMLElement).click();
		expect((find('#account') as HTMLDetailsElement).open).toBe(false);
		expect((find('#settings') as HTMLDetailsElement).open).toBe(true);
		expect((document.activeElement as HTMLSelectElement).name).toBe('tema');
		press('Escape');
		expect(document.activeElement).toBe(find('#settings > summary'));
		openIt('#account');
		press('k');
		press('k');
		(document.activeElement as HTMLElement).click();
		expect(ui.help).toBe(true);
	});
	it('a token has no account page', () => {
		bar({ token: { id: null, name: 'ci', expiresAt: Date.now() + 3_600_000, kind: 'token', username: null, displayName: null } });
		expect(find('#account a[href^="/usuarios"]')).toBeNull();
		expect(find('#account .warn')).not.toBeNull();
	});
});
