// The lists that stay beside the page they opened (books, groups), and the rows of the pages about other servers: what a
// row says and what it offers.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync, mount, unmount, type Component } from 'svelte';
import { decodeVault } from '#lib/admin.ts';
import { decodeTree } from '#lib/enterprise.ts';
import { pt } from '#lib/i18n/index.ts';
import { findAction, rowsOf } from '#lib/keys/dom.ts';
import { decodeTrust } from '#lib/trust.ts';
import { VAULT_ID, vault } from '../../test/fake-api.ts';

const state = vi.hoisted(() => ({ page: { url: new URL('https://painel.example/'), data: {} as Record<string, unknown> }, navigating: { to: null as { url: URL } | null } }));
vi.mock('$app/state', () => state);
vi.mock('$app/forms', () => ({ enhance: () => {} }));
const { default: Books } = await import('../../routes/(painel)/cofres/+layout.svelte');
const { default: Groups } = await import('../../routes/(painel)/grupos/+layout.svelte');
const { default: Federations } = await import('../../routes/(painel)/federacoes/+page.svelte');
const { default: Trusted } = await import('../../routes/(painel)/federacoes/confianca/+page.svelte');

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
	this.setAttribute('open', '');
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
	this.removeAttribute('open');
};

const id = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;
let app: Record<string, unknown> | null = null;
let main: HTMLElement;
afterEach(() => {
	if (app) unmount(app);
	app = null;
	document.body.innerHTML = '';
	state.page.data = {};
	state.navigating.to = null;
});
function show(page: unknown, path: string, data: Record<string, unknown>) {
	state.page.url = new URL(path, 'https://painel.example');
	main = document.createElement('main');
	main.id = 'conteudo';
	document.body.append(main);
	const children = createRawSnippet(() => ({ render: () => '<p id="beside">ao lado</p>' }));
	app = mount(page as Component<Record<string, unknown>>, { target: main, props: { data, params: {}, form: null, children } });
	flushSync();
}
const rows = () => [...main.querySelectorAll<HTMLElement>('tbody tr')];
const offers = (row: Element) => [...row.querySelectorAll('button')].map((b) => b.textContent?.trim());

describe('the list of books', () => {
	const other = vault({ id: id(2), slug: 'receitas', name: 'Receitas', federation: { role: 'home', active_links: 1, mode: 'mirror', publish: false } });
	const shelf = (over = {}) => ({ shelf: { items: [vault(), other].map(decodeVault), next: null, q: '', query: '', order: 'nome', named: true, cut: null, failed: false, ...over } });

	it('one that could not be read says so in its pane, and the open book stays', () => {
		show(Books, `/cofres/${VAULT_ID}`, shelf({ items: [], failed: true }));
		const pane = main.querySelector('[data-pane="list"]')!;
		expect(pane.textContent).toContain(pt.common.error.list);
		expect(pane.textContent).not.toContain(pt.vaults.emptyTitle);
		expect(pane.querySelector('a')!.getAttribute('href')).toBe(`/cofres/${VAULT_ID}`);
		expect(main.querySelector('#beside')).not.toBeNull();
	});

	it('the order menu keeps the search, shows what it sorts by, and never looks like a filter that is on', () => {
		const books = [vault({ crdt_bytes: 2_000_000 }), other].map(decodeVault);
		show(Books, '/cofres?busca=di&ordem=tamanho', shelf({ items: books, q: 'di', order: 'tamanho', query: 'busca=di&ordem=tamanho', cut: { of: 640, more: false } }));
		const menu = main.querySelector('details.menu')!;
		expect(menu.querySelector('summary')!.textContent).toBe('Ordenar por: Tamanho');
		expect(menu.classList.contains('set')).toBe(false);
		expect([...menu.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/cofres?busca=di', '/cofres?busca=di&ordem=mudanca', '/cofres?busca=di&ordem=tamanho']);
		expect(menu.querySelector('[aria-current]')!.textContent).toBe('Tamanho');
		expect(rows()[0].querySelector('.value')!.textContent).toMatch(/MB/);
		expect(main.querySelector<HTMLInputElement>('input[type="hidden"][name="ordem"]')!.value).toBe('tamanho');
		expect(main.querySelector('[data-pane="list"]')!.textContent).toContain('Os 2 primeiros de 640');
	});

	it('the first order says what it goes by: the name, or the identifier when the books take more than a page', () => {
		for (const named of [true, false]) {
			show(Books, '/cofres', shelf({ named }));
			expect(main.querySelector('details.menu summary')!.textContent).toBe(`Ordenar por: ${named ? 'Nome' : 'Identificador'}`);
			unmount(app!);
			app = null;
			main.remove();
		}
	});
	it('beside a book the page is there before the list, which comes when it is ready', async () => {
		let ready = (_: unknown) => {};
		show(Books, `/cofres/${VAULT_ID}`, { shelf: new Promise((r) => (ready = r)) });
		expect(main.querySelector('#beside')).not.toBeNull();
		expect(rows()).toHaveLength(0);
		expect(main.querySelector('[data-pane="list"] [role="status"]')).not.toBeNull();
		ready(shelf().shelf);
		await new Promise((r) => setTimeout(r));
		flushSync();
		expect(rows()).toHaveLength(2);
	});
	it('says that the largest may be among the books that were not read', () => {
		show(Books, '/cofres?ordem=tamanho', shelf({ order: 'tamanho', cut: { of: 1000, more: true } }));
		expect(main.querySelector('.cut')!.textContent).toContain('pode estar entre os que não foram');
	});

	it('is the page itself on its own address, and a section beside an open book', () => {
		show(Books, '/cofres', shelf());
		expect(main.querySelector('h1')?.textContent).toBe(pt.vaults.title);
		expect(main.querySelector('tbody [aria-current]')).toBeNull();
		unmount(app!);
		main.remove();
		show(Books, `/cofres/${VAULT_ID}`, shelf());
		expect(main.querySelector('h1')).toBeNull();
		expect(main.querySelector('[data-pane="page"] #beside')).not.toBeNull();
		expect(rows().map((r) => r.querySelector('a')!.getAttribute('aria-current'))).toEqual(['page', null]);
	});
	it('a book opened from a search takes the search along', () => {
		show(Books, '/cofres?busca=di', shelf({ q: 'di', query: 'busca=di' }));
		expect(rows()[0].querySelector('a')!.getAttribute('href')).toBe(`/cofres/${VAULT_ID}?lista=busca%3Ddi`);
		expect(main.querySelector<HTMLInputElement>('input[type="search"]')!.value).toBe('di');
	});
	it('marks the row that was asked for before its page is there, and says a federated book to a screen reader', () => {
		state.navigating.to = { url: new URL(`https://painel.example/cofres/${id(2)}`) };
		show(Books, '/cofres', shelf());
		expect(rows()[1].querySelector('a')!.getAttribute('aria-current')).toBe('page');
		expect(rows()[1].querySelector('.sr-only')!.textContent).toContain(pt.vaults.cols.federation);
	});
	it('says that a book was deleted, and what an empty search is', () => {
		state.page.data = { deleted: 'velho' };
		show(Books, '/cofres?apagado=velho', shelf({ items: [], q: 'zz' }));
		expect(main.querySelector('[role="status"]')!.textContent).toContain('velho');
		expect(main.textContent).toContain(pt.vaults.emptySearchTitle);
	});
});

describe('the list of groups', () => {
	const node = (n: number, slug: string, children: unknown[] = []) => ({ id: id(n), slug, name: slug.toUpperCase(), parent_id: null, depth: 1, description: '', members: n, created_at: '2026-12-01T00:00:00Z', children });
	const tree = decodeTree({ roots: [node(3, 'cozinha', [node(4, 'confeitaria')])] });

	it('is a tree in one list, and `a` makes a group from any page of it', () => {
		show(Groups, `/grupos/${id(4)}`, { groups: { hasOrg: true, tree } });
		const [top, sub] = rows().map((r) => r.querySelector('a')!);
		expect(parseInt(sub.style.paddingInlineStart)).toBeGreaterThan(parseInt(top.style.paddingInlineStart));
		expect(sub.textContent).toContain(`${pt.groups.cols.level} 2`);
		expect(sub.getAttribute('aria-current')).toBe('page');
		findAction(document, null, 'a')!.el.click();
		flushSync();
		expect(document.querySelector('dialog[open] form')!.getAttribute('action')).toBe('/grupos?/create');
	});
	it('without an organization offers no group, only the way to one', () => {
		show(Groups, '/grupos', { groups: { hasOrg: false, tree: [] } });
		expect(findAction(document, null, 'a')).toBeNull();
		expect(document.querySelector('dialog')).toBeNull();
		expect(main.querySelector('a[href="/organizacao"]')).not.toBeNull();
	});
});

describe('links with other servers', () => {
	const link = (over = {}) => ({
		id: id(5), vault: { id: VAULT_ID, slug: 'diario', name: 'Diário' }, role: 'follower', peerUrl: 'https://outro.example', jurisdiction: null, status: 'active', lastAckedSeq: 9, controlSeq: null,
		createdAt: '2026-11-01T10:00:00Z', revokedAt: null, mode: 'mirror', lagSeq: 4, pendingDeletes: 2, oldestPendingDeleteAt: null, lastContactAt: null, pausedAt: null, promotedAt: null, homeSeq: 0,
		violations24h: 1, divergent24h: 0, backfill: null, lastIntegrityAt: null, ...over
	});
	const t = pt.federations;
	it('offers only what the state of the link allows', () => {
		show(Federations, '/federacoes', { items: [link(), link({ id: id(6), pausedAt: '2026-12-01T00:00:00Z' }), link({ id: id(7), role: 'home', mode: 'replica', controlSeq: 12 }), link({ id: id(8), status: 'revoked' })], next: null, vault: null, mode: null });
		expect(rows().map(offers)).toEqual([[t.pause, t.resync, t.revoke], [t.resume, t.resync, t.revoke], [t.pause, t.revoke], []]);
		// Resuming asks too, whichever way it is reached.
		const resume = rows()[1].querySelector('form[action="?/resume"] button')!;
		expect(resume.getAttribute('data-confirm')).toBe('tap');
	});
	it('says how far behind a mirror is, and what the other side has not confirmed', () => {
		show(Federations, '/federacoes', { items: [link(), link({ id: id(7), role: 'home', mode: 'replica', controlSeq: 12 })], next: null, vault: null, mode: null });
		const [mirror, home] = rows().map((r) => r.textContent!.replace(/\s+/g, ' '));
		for (const s of ['https://outro.example', '4 atrás', '2 exclusões pendentes', '1 violação']) expect(mirror).toContain(s);
		expect(home).toContain(`${t.cols.pending}: 3`);
	});
	it('?linha= opens a trusted server without a script, and the revoked one offers nothing', () => {
		const raw = { id: id(9), url: 'https://outro.example', fingerprint: '0123 4567 89ab cdef 0123 4567 89ab cdef', trust_level: 'link', status: 'revoked', approved_at: '2026-11-01T10:00:00Z', links: 0 };
		show(Trusted, `/federacoes/confianca?linha=${id(9)}`, { available: true, trusts: [decodeTrust(raw)], self: { fingerprint: raw.fingerprint, url: null }, health: null, books: {} });
		expect(document.getElementById(`line-${id(9)}`)!.textContent).toContain('https://outro.example');
		expect(main.querySelector('[data-part] button')).toBeNull();
		expect(main.querySelector('[data-open]')!.getAttribute('href')).toBe('/federacoes/confianca');
	});
	it('a key nobody verified is shown as such, and never typed into the form that pins one', () => {
		const pending = 'aaaa bbbb cccc dddd eeee ffff 0000 1111';
		const raw = { id: id(9), url: 'https://outro.example', fingerprint: '0123 4567 89ab cdef 0123 4567 89ab cdef', trust_level: 'link', status: 'active', approved_at: '2026-11-01T10:00:00Z', unverified_pending_fingerprint: pending, pending_at: '2026-12-01T10:00:00Z', links: 1 };
		show(Trusted, '/federacoes/confianca', { available: true, trusts: [decodeTrust(raw), decodeTrust({ ...raw, id: id(8), status: 'revoked' })], self: { fingerprint: raw.fingerprint, url: null }, health: null, books: {} });
		const [live, revoked] = rowsOf(document);
		// One line each, and the warning is on the line itself.
		expect(live.querySelector('td.why')!.textContent).toBe(pt.trust.pending.label);
		expect(revoked.querySelector('td.why')!.textContent).toBe('1 vínculo');
		expect(offers(live)).toEqual([pt.trust.revoke]);
		expect(offers(revoked)).toEqual([]);
		live.querySelector<HTMLElement>('[data-open]')!.click();
		flushSync();
		const part = live.nextElementSibling!;
		expect(rowsOf(document)).toEqual([live, revoked]);
		expect(part.querySelector('.banner.alert')!.textContent).toContain(pending);
		expect(part.textContent).toContain(raw.fingerprint);
		expect(offers(part)).toEqual([pt.trust.edit, pt.trust.repin]);
		part.querySelectorAll('button')[1].click();
		flushSync();
		expect([...document.querySelectorAll<HTMLInputElement>('dialog[open] input:not([type="hidden"])')].map((x) => x.value).join('')).toBe('');
	});
});
