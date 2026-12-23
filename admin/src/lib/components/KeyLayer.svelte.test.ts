// The keyboard layer over a page: tabs, the page's own keys, rows that lack an action, Esc in a field, and hints.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { pt } from '#lib/i18n/index.ts';
import { HELP, bindings } from '#lib/keys/keymap.ts';
import { GOTO } from '#lib/nav.ts';
import { ui } from '#lib/ui.svelte.ts';

const nav = vi.hoisted(() => ({ goto: vi.fn(), navigating: { to: null as null | { url: URL } }, page: { url: new URL('https://x.example/usuarios'), data: { features: { trust: false, webhooks: false, requests: false } } } }));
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
	// The `?` sheet of one test is not left open over the next.
	ui.help = ui.palette = false;
	nav.goto.mockReset();
	vi.restoreAllMocks();
});

const clicked = vi.fn();
function open(path: string, html: string, features = { trust: false, webhooks: false, requests: false }) {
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

describe('what a row says at length', () => {
	const LONG = '<table><tbody><tr data-about="direto · por Cozinha · por Sal\u00e3o"><td><a href="#1">um</a></td></tr><tr><td><a href="#2">dois</a></td></tr></tbody></table>';
	const about = () => document.querySelector('.legend .about')?.textContent ?? null;
	it('is on the margin line while the keys are on it, and nowhere else', () => {
		open('/usuarios', LONG);
		expect(about()).toBe('direto · por Cozinha · por Sal\u00e3o');
		press('j');
		expect(about()).toBeNull();
		press('k');
		expect(about()).toContain('por Cozinha');
		// Something else to say comes first.
		press('g');
		expect(about()).toBeNull();
	});
});

describe('a list and the page it opened', () => {
	const row = (id: string, more = '') => `<tr id="${id}"><td><a href="/usuarios/${id}"${more}>${id}</a></td></tr>`;
	const SPLIT = `<section data-pane="list" tabindex="-1"><button id="new" data-key="a" data-opens-confirm>Nova</button><input id="who" type="search"><table><tbody>${row('ana')}${row('bia', ' aria-current="page"')}${row('caio')}</tbody></table></section>
		<div data-pane="page"><button id="give" data-key="a" data-opens-confirm>Dar acesso</button><button id="off" data-key="d" data-opens-confirm>Desativar</button><input id="books" type="search"><table><tbody><tr id="book"><td>livro</td></tr></tbody></table></div>`;
	const split = (path: string) => {
		open(path, SPLIT);
		document.body.insertAdjacentHTML('beforeend', '<nav data-rail-nav><a id="menu" href="#m" aria-current="page">Pessoas</a></nav>');
	};
	const cursor = () => document.querySelector('[data-cursor]')?.id;
	beforeEach(() => Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get: () => document.body }));
	afterEach(() => void Reflect.deleteProperty(HTMLElement.prototype, 'offsetParent'));

	it('the page has the keys when it opens; h and l walk menu, list, page', () => {
		split('/usuarios/bia');
		expect(cursor()).toBeUndefined();
		press('h');
		expect(cursor()).toBe('bia');
		press('h');
		expect(document.activeElement!.id).toBe('menu');
		press('l');
		expect(cursor()).toBe('bia');
		press('j');
		expect(cursor()).toBe('caio');
		press('l');
		expect(cursor()).toBeUndefined();
		expect(document.activeElement!.id).toBe('conteudo');
		press('j');
		expect(cursor()).toBe('book');
	});
	it('no key of the list reaches the person open beside it', () => {
		split('/usuarios/bia');
		press('a', 'd');
		expect(clicked.mock.calls.flat()).toEqual(['give', 'off']);
		clicked.mockReset();
		press('h', 'd', 'a');
		expect(clicked.mock.calls.flat()).toEqual(['new']);
	});
	it('/ looks in the list only from the list', () => {
		split('/usuarios/bia');
		press('/');
		expect(document.activeElement!.id).not.toBe('who');
		press('h', '/');
		expect(document.activeElement!.id).toBe('who');
	});
	it('the focus moves the keys along: Tab or a click into the other pane', () => {
		split('/usuarios/bia');
		document.querySelector<HTMLElement>('#caio a')!.focus();
		flushSync();
		expect(cursor()).toBe('caio');
		document.getElementById('give')!.focus();
		flushSync();
		expect(cursor()).toBeUndefined();
		press('d');
		expect(clicked).toHaveBeenLastCalledWith('off');
	});
	it('the list alone has the keys', () => {
		split('/usuarios');
		expect(cursor()).toBe('ana');
		press('a');
		expect(clicked.mock.calls.flat()).toEqual(['new']);
	});
	it('Esc in the menu returns to the page and goes nowhere', () => {
		split('/usuarios');
		press('h');
		expect(document.activeElement!.id).toBe('menu');
		press('Escape');
		expect(document.activeElement!.id).toBe('conteudo');
		expect(nav.goto).not.toHaveBeenCalled();
	});
	it('Esc goes up by the page\'s own link, which keeps the search of the list', () => {
		open('/usuarios/bia', '<a data-up href="/usuarios?busca=b">Pessoas</a>');
		press('Escape');
		expect(nav.goto).toHaveBeenLastCalledWith('/usuarios?busca=b');
	});
});

it('b presses the button of the menu that is on screen, never from a field, and says so when there is none', () => {
	open('/sessoes', `<input id="q" type="search">${ROWS}`);
	press('b');
	expect(legend()).toContain(pt.keys.cmd['admin.rail.toggle']);
	const pressed: string[] = [];
	for (const id of ['fold', 'unfold']) {
		const b = document.createElement('button');
		b.dataset.railToggle = '';
		b.addEventListener('click', () => pressed.push(id));
		Object.defineProperty(b, 'offsetParent', { get: () => (id === 'unfold' ? document.body : null) });
		document.body.append(b);
	}
	press('b');
	expect(pressed).toEqual(['unfold']);
	document.getElementById('q')!.focus();
	press('b');
	expect(pressed).toEqual(['unfold']);
});

describe('the bottom line', () => {
	const keys = () => [...document.querySelectorAll('.legend li b')].map((b) => b.textContent);
	it('says at most four keys, the row\'s own first, and `?` after them; no pill for where you are', () => {
		open('/sessoes', `<input type="search"><button data-key="a" data-opens-confirm>Novo</button><button data-key="m" data-opens-confirm>Mais</button>${ROWS}`);
		expect(keys()).toEqual(['j k', 'Enter', 'd', 'a']);
		expect(document.querySelector('.legend .help')!.textContent).toContain(pt.keys.legend.help);
		expect(document.querySelector('.legend .pill')).toBeNull();
		press('j');
		// The second row opens nothing and has no key of its own.
		expect(keys()).toEqual(['j k', 'a', '/', 'm']);
	});
	it('follows the focus into a search field and back', async () => {
		open('/sessoes', `<input id="q" type="search">${ROWS}`);
		document.getElementById('q')!.focus();
		flushSync();
		expect(keys()).toEqual(['Enter', 'Esc']);
		expect(document.querySelector('.legend .pill')!.textContent).toBe(pt.keys.legend.modeFilter);
		press('Escape');
		expect(keys()).toEqual(['j k', 'Enter', 'd', '/']);
	});
	it('a row open in place: Enter and Esc close it, and Esc does so before going anywhere', async () => {
		open('/auditoria', '<table><tbody><tr><td><button id="line" data-open aria-expanded="true">um</button></td></tr><tr data-part><td>detalhe</td></tr></tbody></table>');
		expect(legend()).toContain(pt.keys.legend.close);
		press('Escape');
		expect(clicked).toHaveBeenLastCalledWith('line');
		expect(document.querySelector('[data-cursor]')).not.toBeNull();
	});
	it('says so while a menu or a confirm of the page is open', async () => {
		open('/usuarios', '<details class="menu"><summary>Todas</summary></details><dialog class="confirm"></dialog>');
		document.querySelector('details')!.open = true;
		await vi.waitFor(() => expect(document.querySelector('.legend .pill')?.textContent).toBe(pt.keys.legend.modeMenu));
		document.querySelector('dialog')!.setAttribute('open', '');
		await vi.waitFor(() => expect(document.querySelector('.legend .pill')?.textContent).toBe(pt.keys.legend.modeConfirm));
	});
});

describe('the `?` sheet', () => {
	it('lists every key of the screen by purpose, and each page with its letter', () => {
		const table = bindings(GOTO);
		const said = HELP.flatMap((g) => g.lines.flatMap((l) => l.commands));
		expect(new Set(said).size).toBe(said.length);
		expect(new Set(table.map((b) => b.command))).toEqual(new Set([...said, 'admin.goto']));
		open('/sessoes', ROWS);
		press('?');
		const sheet = document.querySelector('dialog.help')!;
		expect([...sheet.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([...HELP.map((g) => pt.keys.groups[g.id]), pt.keys.groups.go]);
		expect(sheet.querySelectorAll('.jumps dt')).toHaveLength(GOTO.length);
		// Exporting is the audit log's alone.
		expect(sheet.textContent).not.toContain(pt.keys.help.lines.export);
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

it(', opens the appearance menu and lands on the theme', () => {
	open('/sessoes', ROWS);
	const box = document.createElement('details');
	box.id = 'settings';
	box.innerHTML = '<summary>x</summary><select name="tema"></select>';
	document.body.append(box);
	press(',');
	expect(box.open).toBe(true);
	expect((document.activeElement as HTMLSelectElement).name).toBe('tema');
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

describe('an open dialog', () => {
	const PW = '<input id="pw" name="stepup_password" type="password">';
	const page = `${ROWS}<button id="new" data-key="a" data-opens-confirm>Nova</button>`;
	const at = () => document.activeElement!.id;
	const lose = () => (document.activeElement as HTMLElement | null)?.blur();
	const quiet = () => {
		expect(clicked).not.toHaveBeenCalled();
		expect(nav.goto).not.toHaveBeenCalled();
	};
	it('keeps every key: what is typed with the focus out of it goes to the password, an accent first too', () => {
		open('/usuarios/x', `${page}<dialog open>${PW}</dialog>`);
		for (const key of ['j', 'd', 'y', 'a', 'n', 'Dead', ' ']) {
			lose();
			press(key);
			expect(at()).toBe('pw');
		}
		quiet();
	});
	it('never sends it to another field, not even one that comes first', () => {
		open('/usuarios/x', `${page}<dialog open><input id="name" name="confirm" type="text"><input id="r" type="radio">${PW}</dialog>`);
		lose();
		press('s');
		expect(at()).toBe('pw');
		expect(document.querySelector<HTMLInputElement>('#name')!.value).toBe('');
	});
	it('that only has buttons, or fields that are not for a password, drops what is typed', () => {
		for (const inside of ['<button id="no">Cancelar</button>', '<input id="name" type="text"><button id="no">Cancelar</button>']) {
			open('/usuarios/x', `${page}<dialog open>${inside}</dialog>`);
			lose();
			for (const key of ['n', 'd', 'y', ' ', 'Enter', 'Dead']) {
				const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
				document.body.dispatchEvent(e);
				flushSync();
				expect([key, e.defaultPrevented, document.activeElement]).toEqual([key, true, document.body]);
			}
			expect(document.querySelector('dialog')!.open).toBe(true);
			quiet();
			void unmount(app!);
			app = null;
		}
	});
	it('goes to the code once the password is there', () => {
		open('/usuarios/x', `${page}<dialog open>${PW}<input id="code" name="stepup_code" type="text"></dialog>`);
		lose();
		press('1');
		expect(at()).toBe('pw');
		document.querySelector<HTMLInputElement>('#pw')!.value = 'segredo';
		lose();
		press('1');
		expect(at()).toBe('code');
	});
	it('of two, the one with the focus keeps its keys', () => {
		open('/usuarios/x', `${page}<dialog open><input id="top" type="text"></dialog><dialog open>${PW}</dialog>`);
		document.getElementById('top')!.focus();
		press('d');
		expect(at()).toBe('top');
		quiet();
	});
	it('leaves copying, Tab and Esc to the browser', () => {
		open('/usuarios/x', `${page}<dialog open>${PW}</dialog>`);
		for (const init of [{ key: 'c', metaKey: true }, { key: 'c', ctrlKey: true }, { key: 'Tab' }, { key: 'Escape' }]) {
			lose();
			const e = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
			document.body.dispatchEvent(e);
			expect([e.defaultPrevented, document.activeElement]).toEqual([false, document.body]);
		}
	});
});

describe('a line reached with Tab', () => {
	it('takes the letters: `d` is of the rule, never "Apagar o provedor"', () => {
		open('/provedores/x', '<button id="provider" data-key="d" data-opens-confirm>Apagar</button><table><tbody><tr><td><button id="line" data-open>exemplo.com</button><button id="rule" data-key="d" data-opens-confirm>Tirar</button></td></tr></tbody></table>');
		document.getElementById('line')!.focus();
		flushSync();
		press('d');
		expect(clicked).toHaveBeenCalledExactlyOnceWith('rule');
	});
	const LINES = `<table><tbody>${[1, 2, 3].map((n) => `<tr><td><button id="line${n}" data-open>p${n}</button><button id="d${n}" data-key="d" data-opens-confirm>Tirar</button></td></tr>`).join('')}</tbody></table>`;
	/** What the browser does when a dialog closes or the window comes back: the element that had the focus gets it again. */
	const leaveAndReturn = () => {
		const had = document.activeElement as HTMLElement;
		had.blur();
		had.focus();
		flushSync();
	};
	it.each(['line1', 'line3'])('once the keys moved on from %s, the focus coming back does not call the cursor back', (from) => {
		open('/pedidos', LINES);
		document.getElementById(from)!.focus();
		flushSync();
		press(from === 'line1' ? 'j' : 'k');
		expect(document.activeElement?.id).toBe('conteudo');
		press('d');
		leaveAndReturn();
		press('d');
		window.dispatchEvent(new Event('blur'));
		leaveAndReturn();
		window.dispatchEvent(new Event('focus'));
		press('d');
		expect(clicked.mock.calls).toEqual([['d2'], ['d2'], ['d2']]);
	});
	it('a key that stays on the line leaves the focus on its opener', () => {
		open('/pedidos', LINES);
		document.getElementById('line1')!.focus();
		flushSync();
		press('k');
		expect(document.activeElement?.id).toBe('line1');
	});
});
