import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import KeyConfirm from './KeyConfirm.svelte';

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
	this.setAttribute('open', '');
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
	this.removeAttribute('open');
	this.dispatchEvent(new Event('close'));
};

let app: Record<string, unknown> | null = null;
afterEach(() => {
	if (app) unmount(app);
	app = null;
	document.body.innerHTML = '';
});

function open(props: Record<string, unknown>) {
	const onconfirm = vi.fn();
	const oncancel = vi.fn();
	app = mount(KeyConfirm, { target: document.body, props: { open: true, action: 'Desbloquear', subject: 'ana', onconfirm, oncancel, ...props } });
	flushSync();
	const dialog = document.querySelector('dialog')!;
	return { dialog, onconfirm, oncancel };
}
const press = (el: Element, key: string) => {
	el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
	flushSync();
};

describe('KeyConfirm', () => {
	it('confirms on y and cancels on n', () => {
		const a = open({});
		expect(a.dialog.hasAttribute('open')).toBe(true);
		press(a.dialog, 'n');
		expect(a.oncancel).toHaveBeenCalledOnce();
		expect(a.onconfirm).not.toHaveBeenCalled();
		unmount(app!);
		document.body.innerHTML = '';
		const b = open({});
		press(b.dialog, 'y');
		expect(b.onconfirm).toHaveBeenCalledOnce();
		expect(b.oncancel).not.toHaveBeenCalled();
	});
	it('runs once even if y is pressed twice', () => {
		const a = open({});
		press(a.dialog, 'y');
		press(a.dialog, 'y');
		expect(a.onconfirm).toHaveBeenCalledOnce();
	});
	it('with a typed name, y does nothing and the button waits for the exact text', () => {
		const a = open({ danger: true, requireText: 'ana' });
		press(a.dialog, 'y');
		expect(a.onconfirm).not.toHaveBeenCalled();
		const submit = a.dialog.querySelector<HTMLButtonElement>('button[type=submit]')!;
		const input = a.dialog.querySelector<HTMLInputElement>('input')!;
		expect(submit.disabled).toBe(true);
		input.value = 'ana';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		flushSync();
		expect(submit.disabled).toBe(false);
		expect(a.dialog.getAttribute('role')).toBe('alertdialog');
	});
	it('puts the first focus on Cancel for a dangerous prompt, so a bare Enter cannot confirm', () => {
		const a = open({ danger: true });
		expect(document.activeElement).toBe(a.dialog.querySelector('[data-cancel]'));
	});
});
