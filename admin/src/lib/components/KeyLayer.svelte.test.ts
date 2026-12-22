// The keyboard layer over a page: tabs, the page's own keys, rows that lack an action, Esc in a field, and hints.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { pt } from '#lib/i18n/index.ts';

const nav = vi.hoisted(() => ({ goto: vi.fn(), navigating: { to: null as null | { url: URL } }, page: { url: new URL('https://x.example/usuarios'), data: { features: { trust: false, webhooks: false } } } }));
vi.mock('$app/navigation', () => ({ goto: nav.goto, afterNavigate: () => {} }));
vi.mock('$app/state', () => ({ page: nav.page, navigating: nav.navigating }));
const { default: KeyLayer } = await import('./KeyLayer.svelte');

let app: Record<string, unknown> | null = null;
beforeAll(() => {
	HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
		this.setAttribute('open', '');
	};
	HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
		this.removeAttribute('open');
	};
	HTMLElement.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 40, height: 20, top: 5, left: 5, bottom: 25, right: 45 } as DOMRect));
afterEach(() => {
	if (app) unmount(app);
	app = null;
	document.body.innerHTML = '';
	nav.goto.mockReset();
	vi.restoreAllMocks();
});

const clicked = vi.fn();
function open(path: string, html: string, features = { trust: false, webhooks: false }) {
	nav.page.url = new URL(`https://x.example${path}`);
	nav.page.data.features = features;
	clicked.mockReset();
	document.body.innerHTML = `<main id="conteudo" tabindex="-1">${html}</main>`;
	for (const b of document.querySelectorAll<HTMLElement>('#conteudo button')) b.addEventListener('click', () => clicked(b.id));
	app = mount(KeyLayer, { target: document.body });
	flushSync();
}
function press(...keys: string[]) {
	for (const key of keys) {
		(document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
		flushSync();
	}
}
const legend = () => document.querySelector('.legend')!.textContent!;
const ROWS = '<table><tbody><tr id="r1"><td><a href="#1">um</a></td><td><button id="end" data-key="d" data-opens-confirm>Encerrar</button></td></tr><tr id="r2"><td>dois</td></tr></tbody></table>';

describe('tabs', () => {
	it('[ and ] move between the pages of the area, and say so when there is one', () => {
		open('/usuarios', '');
		press(']');
		expect(nav.goto).toHaveBeenLastCalledWith('/grupos');
		press('[');
		expect(nav.goto).toHaveBeenLastCalledWith('/sessoes');
		expect(legend()).toContain('abas');
	});
	it('a quick second press counts from the page on its way', () => {
		open('/usuarios', '');
		nav.navigating.to = { url: new URL('https://x.example/grupos') };
		press(']');
		nav.navigating.to = null;
		expect(nav.goto).toHaveBeenLastCalledWith('/sessoes');
	});
	it('an area with one page does not navigate', () => {
		open('/organizacao', '');
		press(']');
		expect(nav.goto).not.toHaveBeenCalled();
		expect(legend()).toContain(pt.keys.notice.oneTab);
	});
});

describe('row and page keys', () => {
	const PAGE = `<button id="add" data-key="a" data-opens-confirm>Dar acesso <kbd aria-hidden="true">a</kbd></button><button id="more" data-key="m" data-opens-confirm>Mais</button>
		<button id="wipe" data-key="d" data-opens-confirm>Apagar livro</button>`;

	it('a list opens with the cursor on its first row; the legend says what each key does there', () => {
		open('/sessoes', ROWS);
		expect(document.querySelector('[data-cursor]')!.id).toBe('r1');
		expect(legend()).toContain('encerrar');
	});
	it('a and m reach the page from any row; d on a row without it never reaches the page', () => {
		open('/cofres', PAGE + ROWS);
		press('j');
		expect(document.querySelector('[data-cursor]')!.id).toBe('r2');
		press('a');
		press('m');
		press('d');
		expect(clicked.mock.calls.flat()).toEqual(['add', 'more']);
		expect(legend()).toContain(pt.keys.notice.none.split('{')[0]);
		press('k', 'd');
		expect(clicked).toHaveBeenLastCalledWith('end');
	});
	it('a detail page starts on the page, so its own d answers', () => {
		open('/cofres/abc', PAGE + ROWS);
		expect(document.querySelector('[data-cursor]')).toBeNull();
		press('d');
		expect(clicked).toHaveBeenLastCalledWith('wipe');
	});
	it('a and m without a control on the page show the notice', () => {
		open('/tokens', ROWS);
		press('a');
		expect(legend()).toContain('adicionar');
		press('m');
		expect(clicked).not.toHaveBeenCalled();
	});
	it('nothing answers while a dialog is open', () => {
		open('/cofres', `${PAGE}<dialog open><button id="in">Cancelar</button></dialog>`);
		document.getElementById('in')!.focus();
		press('a', 'm', 'd', ']');
		expect(clicked).not.toHaveBeenCalled();
		expect(nav.goto).not.toHaveBeenCalled();
	});
	it('d y d y never goes from the last person to a group, nor to the page', async () => {
		const row = (id: string, kind: string) => `<tr id="${id}" data-kind="${kind}"><td>${id}</td><td><button id="x-${id}" data-key="d" data-opens-confirm>Remover</button></td></tr>`;
		open('/cofres/abc', `${PAGE}<table><tbody>${row('ana', 'person')}${row('bia', 'person')}${row('eng', 'grant')}</tbody></table>`);
		press('j', 'j', 'd');
		document.getElementById('bia')!.remove();
		await vi.waitFor(() => expect(document.querySelector('[data-cursor]')?.id).toBe('ana'));
		press('d');
		document.getElementById('ana')!.remove();
		await vi.waitFor(() => expect(legend()).not.toContain('remover'));
		expect(document.querySelector('[data-cursor]')).toBeNull();
		press('d');
		expect(clicked.mock.calls.flat()).toEqual(['x-bia', 'x-ana']);
		expect(legend()).toContain(pt.keys.notice.pickRow);
		press('a');
		expect(clicked).toHaveBeenLastCalledWith('add');
		press('j', 'd');
		expect(clicked).toHaveBeenLastCalledWith('x-eng');
	});
	it('after the only row goes away, the page answers again once the person moves', async () => {
		window.scrollBy = vi.fn() as never;
		open('/provedores/abc', `${PAGE}<table><tbody><tr id="only"><td>um</td><td><button id="x" data-key="d" data-opens-confirm>Tirar</button></td></tr></tbody></table>`);
		press('j', 'd');
		document.getElementById('only')!.remove();
		await vi.waitFor(() => expect(legend()).not.toContain('tirar'));
		press('d');
		expect(clicked.mock.calls.flat()).toEqual(['x']);
		expect(legend()).toContain(pt.keys.notice.rowGone);
		press('j', 'd');
		expect(clicked).toHaveBeenLastCalledWith('wipe');
	});
	it.each([['gg', ['g', 'g']], ['G', ['G']]])('%s gives the keys back to the page too', (_, keys) => {
		window.scrollTo = vi.fn() as never;
		open('/provedores/abc', `${PAGE}<table><tbody><tr id="only"><td>um</td></tr></tbody></table>`);
		press('j');
		document.getElementById('only')!.remove();
		press('d');
		expect(clicked).not.toHaveBeenCalled();
		press(...keys, 'd');
		expect(clicked).toHaveBeenLastCalledWith('wipe');
	});
	it('a key in the same frame as the row going away does not reach the page', () => {
		open('/cofres/abc', `${PAGE}<table><tbody><tr id="only" data-kind="person"><td>um</td></tr><tr id="eng" data-kind="grant"><td>dois</td><td><button id="x-eng" data-key="d" data-opens-confirm>Tirar</button></td></tr></tbody></table>`);
		press('j');
		document.getElementById('only')!.remove();
		press('d');
		expect(clicked).not.toHaveBeenCalled();
		expect(legend()).toContain(pt.keys.notice.pickRow);
	});
	it('the cursor stays on the neighbour when its row goes away', async () => {
		open('/sessoes', ROWS);
		press('j');
		document.getElementById('r2')!.remove();
		await vi.waitFor(() => expect(document.querySelector('[data-cursor]')?.id).toBe('r1'));
	});
});

it(', opens appearance and account and lands on the theme', () => {
	Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get: () => document.body });
	open('/sessoes', ROWS);
	const box = document.createElement('details');
	box.className = 'look';
	box.innerHTML = '<summary>x</summary><select name="tema"></select>';
	document.body.append(box);
	press(',');
	expect(box.open).toBe(true);
	expect((document.activeElement as HTMLSelectElement).name).toBe('tema');
	Reflect.deleteProperty(HTMLElement.prototype, 'offsetParent');
});

it('a tap on a data-confirm="tap" control asks like its key, and runs once only after yes', async () => {
	open('/', '<table><tbody><tr><td>Bia</td><td><button id="un" data-key="u" data-confirm="tap"><b>Desbloquear</b></button></td></tr></tbody></table>');
	const tap = () => {
		document.querySelector<HTMLElement>('#un b')!.click();
		flushSync();
	};
	const dialog = () => document.querySelector<HTMLDialogElement>('.keyconfirm[open]');
	tap();
	expect(dialog()!.textContent).toContain('Desbloquear');
	expect(dialog()!.textContent).toContain('Bia');
	expect(clicked).not.toHaveBeenCalled();
	dialog()!.querySelector<HTMLElement>('[data-cancel]')!.click();
	flushSync();
	expect(clicked).not.toHaveBeenCalled();
	await tick();
	expect(document.activeElement!.id).toBe('un');
	tap();
	dialog()!.querySelector<HTMLElement>('[data-ok]')!.click();
	flushSync();
	expect(clicked).toHaveBeenCalledTimes(1);
	tap();
	expect(clicked).toHaveBeenCalledTimes(1);
	expect(dialog()).not.toBeNull();
});

describe('after "yes" in the confirm', () => {
	const LIST = '<table><tbody><tr id="a"><td>Bia</td><td><form><button id="un" type="submit" data-key="u" data-confirm="tap">Desbloquear</button></form></td></tr><tr id="b"><td>Caio</td></tr></tbody></table>';
	const submitted = vi.fn((e: Event) => e.preventDefault());
	const yes = async () => {
		document.querySelector<HTMLElement>('.keyconfirm[open] [data-ok]')!.click();
		flushSync();
		await tick();
	};
	const start = (html = LIST) => {
		open('/', html);
		submitted.mockClear();
		document.querySelector('form')!.addEventListener('submit', submitted);
	};
	it('the focus is back on the control before the server answers, so a refusal keeps it', async () => {
		start();
		document.getElementById('un')!.click();
		flushSync();
		await yes();
		expect(submitted).toHaveBeenCalledTimes(1);
		expect(document.activeElement!.id).toBe('un');
	});
	it('a row removed while the dialog is open: no submit, a notice, and the focus on the page', async () => {
		start();
		document.getElementById('un')!.click();
		flushSync();
		document.getElementById('a')!.remove();
		await yes();
		expect(submitted).not.toHaveBeenCalled();
		expect(clicked).not.toHaveBeenCalled();
		expect(legend()).toContain(pt.keys.notice.pickRow);
		expect(document.activeElement!.id).toBe('conteudo');
	});
	it('a page control removed while the dialog is open says there is nothing to do', async () => {
		start('<h1>Bia</h1><form><button id="un" type="submit" data-key="u" data-confirm="tap">Desbloquear</button></form>');
		document.getElementById('un')!.click();
		flushSync();
		document.querySelector('form')!.remove();
		await yes();
		expect(submitted).not.toHaveBeenCalled();
		expect(legend()).toContain('Nada para “Desbloquear” aqui.');
	});
});

describe('Esc in a page field', () => {
	it('goes to the page content and stays on the page; the next Esc goes up', () => {
		open('/provedores/abc', '<input id="f">');
		document.getElementById('f')!.focus();
		press('Escape');
		expect(document.activeElement?.id).toBe('conteudo');
		expect(nav.goto).not.toHaveBeenCalled();
		press('Escape');
		expect(nav.goto).toHaveBeenLastCalledWith('/provedores');
	});
	it('leaves a dialog field to its dialog', () => {
		open('/provedores/abc', '<dialog open><input id="f"></dialog>');
		document.getElementById('f')!.focus();
		press('Escape');
		expect(document.activeElement?.id).toBe('f');
	});
});

it('f labels a closed "Avançado" and opens it', async () => {
	open('/provedores/abc', '<details><summary>Avançado</summary><input></details>');
	press('f');
	await tick();
	// The only target on the page besides the hidden field: its label is the first letter.
	press('a');
	expect(document.querySelector('details')!.open).toBe(true);
});
