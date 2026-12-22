// The "Mais" list: it owns the keyboard while open, gives the focus back, and its items answer their own key when closed.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { findAction } from '#lib/keys/dom.ts';
import MoreMenu from './MoreMenu.svelte';

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
	this.setAttribute('open', '');
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
	this.removeAttribute('open');
};

const runs = { reset: vi.fn(), unlock: vi.fn(), wipe: vi.fn() };
let app: Record<string, unknown>;
let outside = vi.fn();
beforeEach(() => {
	document.body.innerHTML = '<main id="conteudo"></main>';
	outside = vi.fn();
	window.addEventListener('keydown', outside);
	app = mount(MoreMenu, {
		target: document.getElementById('conteudo')!,
		props: {
			label: 'Ana',
			items: [
				{ label: 'Redefinir senha', key: 'r', run: runs.reset },
				{ label: 'Desbloquear', key: 'u', run: runs.unlock },
				{ label: 'Desativar', key: 'd', danger: true, run: runs.wipe }
			]
		}
	});
	flushSync();
});
afterEach(() => {
	window.removeEventListener('keydown', outside);
	unmount(app);
	runs.reset.mockReset();
	runs.wipe.mockReset();
});

const opener = () => document.querySelector<HTMLButtonElement>('[data-key=m]')!;
const list = () => document.querySelector('dialog')!;
const at = () => document.activeElement!.textContent!.trim();
function press(...keys: string[]) {
	for (const key of keys) document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
	flushSync();
}

it('j and k move and wrap, and no key leaves the list', () => {
	opener().click();
	expect(at()).toContain('Redefinir senha');
	press('j');
	expect(at()).toContain('Desbloquear');
	press('k', 'k');
	expect(at()).toContain('Desativar');
	press('j');
	expect(at()).toContain('Redefinir senha');
	expect(outside).not.toHaveBeenCalled();
	expect(runs.reset).not.toHaveBeenCalled();
});

it('Esc closes and gives the focus back to the button', () => {
	opener().click();
	press('Escape');
	expect(list().open).toBe(false);
	expect(document.activeElement).toBe(opener());
});

it('an item closes the list first, so its dialog gives the focus back to the button', async () => {
	runs.wipe.mockImplementation(() => {
		expect(list().open).toBe(false);
		expect(document.activeElement).toBe(opener());
	});
	opener().click();
	press('d');
	await tick();
	expect(runs.wipe).toHaveBeenCalledOnce();
});

it('with the list closed the page finds each item by its key, and every item opens a dialog', async () => {
	expect(findAction(document, null, 'u')?.mode).toBe('opens');
	const reset = findAction(document, null, 'r')!;
	expect(reset.mode).toBe('opens');
	reset.el.click();
	await tick();
	expect(runs.reset).toHaveBeenCalledOnce();
	expect(findAction(document, null, 'm')?.el).toBe(opener());
});
