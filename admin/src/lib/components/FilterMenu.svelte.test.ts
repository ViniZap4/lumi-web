// A filter beside the search: it says what is in force, and owns the keyboard while it is open.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import FilterMenu from './FilterMenu.svelte';

const options = (on: number) => ['Todas', 'Ativas', 'Bloqueadas'].map((label, n) => ({ label, href: `#${n}`, on: n === on }));
let app: Record<string, unknown> | null = null;
let outside = vi.fn();
beforeEach(() => {
	outside = vi.fn();
	window.addEventListener('keydown', outside);
});
afterEach(() => {
	window.removeEventListener('keydown', outside);
	if (app) unmount(app);
	app = null;
	document.body.innerHTML = '';
});
function render(on: number) {
	app = mount(FilterMenu, { target: document.body, props: { label: 'Estado', options: options(on) } });
	flushSync();
	return document.querySelector('details')!;
}
const at = () => document.activeElement!.textContent!.trim();
const press = (...keys: string[]) => {
	for (const key of keys) document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
	flushSync();
};
function openIt(box: HTMLDetailsElement) {
	box.open = true;
	box.dispatchEvent(new Event('toggle'));
}

it('says the value in force, and stands out only when something is filtered', () => {
	expect(render(0).querySelector('summary')!.textContent).toBe('Estado: Todas');
	expect(document.querySelector('.set')).toBeNull();
	unmount(app!);
	expect(render(2).querySelector('summary')!.textContent).toBe('Estado: Bloqueadas');
	expect(document.querySelector('.set')).not.toBeNull();
});

it('opens on the current value; j and k move and wrap, and no key reaches the page', () => {
	const box = render(1);
	openIt(box);
	expect(at()).toBe('Ativas');
	press('j');
	expect(at()).toBe('Bloqueadas');
	press('j');
	expect(at()).toBe('Todas');
	press('k');
	expect(at()).toBe('Bloqueadas');
	expect(outside).not.toHaveBeenCalled();
});

it('Esc, a choice and a click elsewhere close it', () => {
	const box = render(0);
	openIt(box);
	press('Escape');
	expect(box.open).toBe(false);
	expect(document.activeElement).toBe(box.querySelector('summary'));
	openIt(box);
	box.querySelectorAll('a')[1].click();
	expect(box.open).toBe(false);
	openIt(box);
	document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
	expect(box.open).toBe(false);
});
