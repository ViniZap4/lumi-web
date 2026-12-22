// The people tables (SPEC-ADMIN §2.11): what each row offers. Never an action the contract refuses: own account, owner,
// only Admin, personal book, mirror, follower, archived, disabled account, token session, older server.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { decodeMembers, decodeUser, decodeUserBooks, decodeVault } from '#lib/admin.ts';
import { cursorRow, findAction, rowsOf, setCursor, textOf } from '#lib/keys/dom.ts';
import { pt } from '#lib/i18n/index.ts';
import { bookOffers, mayGive, roleChoices } from '#lib/members.ts';
import { user, vault } from '../../test/fake-api.ts';

vi.mock('$app/state', () => ({ page: { data: {}, url: new URL('https://x/usuarios/1') } }));
const { default: BookPeople } = await import('./BookPeople.svelte');
const { default: UserBooks } = await import('./UserBooks.svelte');

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
	this.setAttribute('open', '');
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
	this.removeAttribute('open');
	this.dispatchEvent(new Event('close'));
};

const id = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;
const [OWNER, ME, BIA, CAIO, VAULT, ADMIN, EDITOR, READER, GROUP] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(id);
const role = (rid: string, name: string, level: string, sensitive = false, members = 2) => ({ id: rid, name, seed: true, members, level, sensitive });
const ROLES = [role(ADMIN, 'Admin', 'admin', true), role(EDITOR, 'Editor', 'edit'), role(READER, 'Viewer', 'read')];
const OLD_ROLES = ROLES.map((r) => ({ id: r.id, name: r.name, seed: r.seed, members: r.members }));
const names: Record<string, string> = { [OWNER]: 'olga', [ME]: 'me', [BIA]: 'bia', [CAIO]: 'caio' };
const member = (uid: string, rid = EDITOR, owner = false) => ({
	user: { id: uid, username: names[uid] }, display_name: '', role: { id: rid, name: 'x' }, owner, joined_at: '2026-12-01T00:00:00Z'
});
const matrixRow = (uid: string, via: string[], ceilings: string[] = []) => ({ user: uid, vault: VAULT, level: 'edit' as const, via, ceilings });
const fed = (mode: string) => ({ role: 'follower', active_links: 1, mode, publish: false });

let app: Record<string, unknown> | null = null;
function clear() {
	if (app) unmount(app);
	app = null;
	document.body.innerHTML = '';
}
afterEach(() => {
	clear();
	vi.unstubAllGlobals();
});

const labels = (el: Element) => [...el.querySelectorAll<HTMLElement>('button')].map((b) => b.dataset.legend ?? textOf(b));
const openDialog = () => [...document.querySelectorAll('dialog')].find((d) => d.hasAttribute('open'))!;
const button = (root: ParentNode, text: string) => [...root.querySelectorAll('button')].find((b) => (b.dataset.legend ?? textOf(b)) === text)!;
const press = (root: ParentNode, text: string) => {
	button(root, text).click();
	flushSync();
};
const grantRow = () => document.querySelector('[data-testid="grant-row"]')!;
/** What the page header would offer for the last book mounted. */
let offered: ReturnType<typeof bookOffers>;

function book(o: { vault?: Record<string, unknown>; roles?: unknown[]; self?: string | null; disabled?: string[]; ceilings?: string[]; grants?: boolean; give?: boolean; matrix?: null } = {}) {
	const { members, roles } = decodeMembers({ members: [member(OWNER, ADMIN, true), member(ME), member(BIA)], roles: o.roles ?? ROLES });
	const v = decodeVault(vault({ id: VAULT, kind: 'group', ...o.vault }));
	const self = o.self === undefined ? ME : o.self;
	const matrix = o.matrix === null ? null : [matrixRow(OWNER, ['owner']), matrixRow(ME, ['direct']), matrixRow(BIA, ['direct', 'group:eng'], o.ceilings), matrixRow(CAIO, ['group:eng', 'org'])];
	offered = bookOffers({ vault: v, members, roles, matrix, self });
	app = mount(BookPeople, {
		target: document.body,
		props: {
			vault: v, members, roles, matrix, self, giveOpen: o.give ?? false,
			grants: o.grants === false ? null : [{ id: GROUP, subjectKind: 'group', subjectId: GROUP, roleId: EDITOR, role: 'Editor', noInherit: true, createdAt: '2026-12-01T00:00:00Z', group: { slug: 'eng', name: 'Engenharia' } }],
			groups: [{ id: GROUP, slug: 'eng', name: 'Engenharia', parentId: null, depth: 1, description: '', members: 2, createdAt: 'x' }],
			names: new Map([[CAIO, 'caio']]), disabled: new Set(o.disabled ?? [])
		}
	});
	flushSync();
	return Object.fromEntries([...document.querySelectorAll('[data-testid="person-row"]')].map((r) => [r.getAttribute('data-copy')!, r]));
}

describe('book: people and groups', () => {
	const values = (rows: Record<string, Element>) => [OWNER, ME, BIA].map((u) => rows[u].querySelector('td.value')!.textContent!.replace(/^Mudar papel:\s*/, '').trim());
	const anyLevel = new RegExp(Object.values(pt.members.levels).join('|'));

	it.each(['group', 'org', 'standard'])('without the matrix a %s book shows roles, never a level, and says it is missing', (kind) => {
		const rows = book({ vault: { kind }, matrix: null });
		expect(values(rows)).toEqual(['x', 'x', 'x']);
		expect(grantRow().querySelector('td.value')!.textContent).not.toMatch(anyLevel);
		expect(document.body.textContent).toContain(pt.members.notes.reachUnknown);
	});
	it('on a personal book, where the matrix is not asked for, a member who is not the owner has a role and no level', () => {
		const rows = book({ vault: { kind: 'personal' }, matrix: null, grants: false });
		expect(values(rows)).toEqual(['x', 'x', 'x']);
		expect(document.body.textContent).not.toContain(pt.members.notes.reachUnknown);
	});

	it('lists groups, members and who only comes in through a group, each with its reach', () => {
		const rows = book();
		expect(grantRow().textContent).toContain('Engenharia');
		expect(grantRow().textContent).toContain('2 pessoas, só diretos');
		expect([...document.querySelectorAll('tbody')][0].querySelector('tr')).toBe(rows[OWNER]);
		expect(rows[OWNER].textContent).toContain('dono');
		expect(rows[ME].textContent).toContain('você');
		expect(rows[BIA].textContent).toContain('direto e por Engenharia');
		expect(rows[CAIO].textContent).toContain('caio');
		expect(rows[CAIO].textContent).toContain('por Engenharia e pela organização');
		expect(offered).toEqual({ person: true, grant: true, join: false });
	});

	it('keeps who only comes in through a group folded, out of the cursor\'s way until it is opened', () => {
		const rows = book();
		const main = document.createElement('main');
		main.id = 'conteudo';
		main.append(...document.body.childNodes);
		document.body.append(main);
		const box = document.querySelector<HTMLDetailsElement>('details.indirect')!;
		expect(box.querySelector('summary')!.textContent).toBe('1 pessoa chega só por grupo ou organização');
		expect(box.contains(rows[CAIO])).toBe(true);
		expect(rowsOf()).not.toContain(rows[CAIO]);
		box.open = true;
		expect(rowsOf()).toContain(rows[CAIO]);
		setCursor(document, rows[CAIO] as HTMLElement);
		expect(cursorRow()).toBe(rows[CAIO]);
		box.open = false;
		expect(cursorRow()).toBeNull();
	});

	it('gives access to a person, a group or the organization from one dialog', async () => {
		book({ give: true });
		await tick();
		await tick();
		const d = openDialog();
		expect(d.querySelector('form')!.getAttribute('action')).toBe('?/member');
		expect((document.activeElement as HTMLElement).getAttribute('role')).toBe('combobox');
		d.querySelector<HTMLInputElement>('input[value=group]')!.click();
		flushSync();
		expect(d.querySelector('form')!.getAttribute('action')).toBe('?/grant');
		expect(d.querySelector<HTMLSelectElement>('select[name=subject_id]')!.value).toBe(GROUP);
		d.querySelector<HTMLInputElement>('input[value=org]')!.click();
		flushSync();
		expect(d.querySelector('[name=subject_id]')).toBeNull();
	});

	it('who comes in through a group shows how far, also beside the control that gives a role', () => {
		const rows = book();
		expect(rows[CAIO].querySelector('td.value button')).not.toBeNull();
		expect(rows[CAIO].querySelector('td.value')!.textContent).toContain(pt.members.levels.edit);
		expect(document.querySelectorAll('.indirect th[scope="col"]')).toHaveLength(4);
	});
	it('says that a grant also reaches the subgroups, and that one reaching yourself is announced', () => {
		book();
		expect(grantRow().textContent).not.toContain(pt.members.what.subgroups);
		press(grantRow(), pt.members.changeRole);
		const list = openDialog().querySelector('ul.effects')!;
		expect(list.textContent).toContain(pt.members.dialog.groupEffect.self);
		expect(list.getAttribute('role')).toBe('list');
		expect(list.children[0].tagName).toBe('LI');
	});
	it('offers nothing on the owner, only leaving on oneself, both on the rest', () => {
		const rows = book();
		expect(labels(rows[OWNER])).toEqual([]);
		expect(labels(rows[ME])).toEqual(['Remover']);
		expect(labels(rows[BIA])).toEqual(['Mudar papel', 'Remover']);
		expect(labels(rows[CAIO])).toEqual(['Dar papel']);
	});

	it('the row keys reach only the row: `d` on the owner never offers to delete the book', () => {
		const rows = book();
		const main = document.createElement('main');
		main.id = 'conteudo';
		main.innerHTML = '<button data-key="d" data-opens-confirm>Apagar livro</button>';
		document.body.append(main);
		expect(findAction(document, rows[OWNER] as HTMLElement, 'd')).toBeNull();
		expect(findAction(document, rows[BIA] as HTMLElement, 'd')?.el.textContent).toBe('Remover');
		expect(findAction(document, rows[BIA] as HTMLElement, 'r')?.el.dataset.legend).toBe('Mudar papel');
		expect(findAction(document, null, 'd')?.el.textContent).toBe('Apagar livro');
	});

	it('protects the only Admin', () => {
		const rows = book({ roles: [{ ...ROLES[0], id: EDITOR, members: 1 }, { ...ROLES[1], id: ADMIN }, ROLES[2]] });
		expect(labels(rows[BIA])).toEqual([]);
		expect(rows[BIA].textContent).toContain('única pessoa Admin');
	});

	it.each([
		['personal', { kind: 'personal' }, 'Livro pessoal'],
		['mirror', { federation: fed('mirror') }, 'Espelho'],
		['follower', { federation: fed('replica') }, 'Livro seguido']
	])('%s: no action at all, and why', (_n, v, why) => {
		const rows = book({ vault: v });
		expect(Object.values(rows).flatMap(labels)).toEqual([]);
		expect(labels(grantRow())).toEqual([]);
		expect(offered).toEqual({ person: false, grant: false, join: false });
		expect(document.querySelector('[role="note"]')!.textContent).toContain(why);
	});

	it('archived: only removal', () => {
		const rows = book({ ceilings: ['archived'] });
		expect(labels(rows[BIA])).toEqual(['Remover']);
		expect(labels(rows[CAIO])).toEqual([]);
		expect(labels(grantRow())).toEqual(['Remover']);
		expect(offered).toEqual({ person: false, grant: false, join: false });
	});

	it('a disabled account can only be narrowed or removed', () => {
		const rows = book({ disabled: [BIA, CAIO] });
		expect(labels(rows[BIA])).toEqual(['Mudar papel', 'Remover']);
		expect(labels(rows[CAIO])).toEqual([]);
		press(rows[BIA], 'Mudar papel');
		expect([...openDialog().querySelectorAll('.role .name')].map((n) => n.textContent)).toEqual(['Editor', 'Viewer']);
	});

	it('a token session and an older server only look at people', () => {
		expect(Object.values(book({ self: null })).flatMap(labels)).toEqual([]);
		expect(document.body.textContent).toContain('Você entrou com um token');
		clear();
		expect(Object.values(book({ roles: OLD_ROLES })).flatMap(labels)).toEqual([]);
		expect(offered).toEqual({ person: false, grant: true, join: false });
	});

	it('a standard book takes people, not groups', () => {
		const rows = book({ vault: { kind: 'standard' }, grants: false });
		expect(labels(rows[BIA])).toEqual(['Mudar papel', 'Remover']);
		expect(offered).toEqual({ person: true, grant: false, join: false });
	});

	it('joining a book is offered only to who has no direct role in it', () => {
		book({ self: CAIO });
		expect(offered).toEqual({ person: true, grant: true, join: true });
	});

	it('removal says plainly who still gets in', () => {
		const rows = book();
		press(rows[BIA], 'Remover');
		expect(openDialog().textContent).toContain('Continua com acesso a este livro por Engenharia');
		press(openDialog(), 'Cancelar');
		press(rows[ME], 'Remover');
		expect(openDialog().textContent).toContain('Sair de diario?');
		expect(openDialog().textContent).toContain('Perde o acesso');
	});

	it('the role dialog starts on the current role', async () => {
		press(book()[BIA], 'Mudar papel');
		await tick();
		expect((document.activeElement as HTMLInputElement).value).toBe(EDITOR);
	});

	it('changing needs another role than the current one; a group keeps its inheritance', () => {
		const rows = book();
		press(rows[BIA], 'Mudar papel');
		const submit = () => openDialog().querySelector<HTMLButtonElement>('button[type=submit]')!;
		expect(submit().disabled).toBe(true);
		openDialog().querySelector<HTMLInputElement>(`input[value="${ADMIN}"]`)!.click();
		flushSync();
		expect(submit().disabled).toBe(false);
		expect(openDialog().textContent).toContain('Este papel gerencia pessoas');
		expect(openDialog().querySelector<HTMLInputElement>('input[name=user]')!.value).toBe(BIA);
		press(openDialog(), 'Cancelar');
		press(grantRow(), 'Mudar papel');
		expect(Object.fromEntries([...openDialog().querySelectorAll<HTMLInputElement>('input[type=hidden]')].map((x) => [x.name, x.value]))).toEqual({
			subject_kind: 'group', subject_id: GROUP, no_inherit: 'on'
		});
	});

	it('the person search is a keyboard combobox that skips who cannot be added', async () => {
		const found = [
			{ id: BIA, title: 'bia', sub: 'Bia', block: null }, { id: ME, title: 'me', sub: '', block: null },
			{ id: id(0), title: 'dora', sub: '', block: 'disabled' }, { id: CAIO, title: 'caio', sub: 'Caio', block: null }
		];
		vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ items: found })));
		book({ give: true });
		const input = openDialog().querySelector<HTMLInputElement>('[role=combobox]')!;
		input.value = 'a';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await new Promise((r) => setTimeout(r, 260));
		await tick();
		const opts = [...openDialog().querySelectorAll('[role=option]')];
		expect(opts.map((o) => o.querySelector('.why')?.textContent ?? null)).toEqual(['já tem papel direto', 'é você', 'conta desativada', null]);
		expect(input.getAttribute('aria-activedescendant')).toBe(opts[3].id);
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
		flushSync();
		expect(openDialog().querySelector<HTMLInputElement>('input[name=user]')!.value).toBe(CAIO);
		expect(input.getAttribute('aria-expanded')).toBe('false');
		const submit = openDialog().querySelector<HTMLButtonElement>('button[type=submit]')!;
		expect(submit.disabled).toBe(true);
		openDialog().querySelector<HTMLInputElement>(`input[value="${EDITOR}"]`)!.click();
		flushSync();
		expect(submit.disabled).toBe(false);
	});
});

describe('person: books they reach', () => {
	const raw = (n: number, over: Record<string, unknown> = {}) => ({
		vault: { id: id(n), slug: `b${n}`, name: '', kind: 'group' }, owner: false, level: 'edit', via: ['direct'], ceilings: [],
		direct: { id: EDITOR, name: 'Editor' }, groups: [], org: null, managed: true, managed_reason: null, ...over
	});
	const viaGroup = [{ group: { id: GROUP, slug: 'eng', name: 'Engenharia' }, role: { id: READER, name: 'Viewer' }, inherited: true }];
	function render(items: unknown[], o: { self?: string | null; state?: string; uid?: string } = {}) {
		app = mount(UserBooks, {
			target: document.body,
			props: {
				user: decodeUser(user({ id: o.uid ?? BIA, username: 'bia', state: o.state ?? 'active' })),
				books: decodeUserBooks({ items, next_cursor: 'c2' }), q: '', self: o.self === undefined ? ME : o.self
			}
		});
		flushSync();
		return [...document.querySelectorAll('[data-testid="user-book-row"]')];
	}

	it('shows direct role, groups, organization, result and what each row allows', () => {
		const rows = render([
			raw(1), raw(2, { direct: null, groups: viaGroup, org: { role: { id: EDITOR, name: 'Editor' } } }), raw(3, { owner: true }),
			raw(4, { managed: false, managed_reason: 'mirror' }), raw(5, { ceilings: ['archived'], level: 'read' })
		]);
		expect(rows.map(labels)).toEqual([['Mudar papel', 'Remover'], ['Dar papel'], [], [], ['Remover']]);
		expect(rows[1].textContent).toContain('por Engenharia e pela organização');
		expect(rows[3].querySelector('[title*="Espelho de outro servidor"]')).not.toBeNull();
		expect(rows[4].textContent).toContain('limitado: arquivado');
		expect(document.querySelector('.pager a')!.getAttribute('href')).toContain('apos=c2');
	});

	it('says what the person can do in the end, never a role that contradicts it, and the source in one short line', () => {
		const many = [...viaGroup, { ...viaGroup[0], group: { id: id(0), slug: 'ops', name: 'Operações' } }];
		const rows = render([raw(1, { direct: { id: READER, name: 'Viewer' }, org: { role: { id: EDITOR, name: 'Editor' } } }), raw(2, { groups: many }), raw(3, { level: 'read', ceilings: ['read_only_book', 'mirror'] })]);
		const cell = (r: Element, c: string) => r.querySelector(`td.${c}`)!.textContent!.trim();
		expect(cell(rows[0], 'value')).toBe('Mudar papel: Edita');
		expect(rows.map((r) => cell(r, 'why .one'))).toEqual(['direto e pela organização', 'direto e mais 2', 'limitado: só leitura']);
		// The short line is for the eye; a screen reader gets all of it.
		expect(rows.map((r) => r.querySelector('td.why .one')!.getAttribute('aria-hidden'))).toEqual(['true', 'true', 'true']);
		expect(cell(rows[1], 'why .sr-only')).toBe('direto · por Engenharia · por Operações · Papel: Editor');
		rows[0].querySelector('td.why .sr-only')!.remove();
		expect(rows[0].querySelector('td.why')!.textContent).not.toContain('Viewer');
		expect(rows[0].querySelector('td.why [title]')!.getAttribute('title')).toContain('Papel: Viewer');
	});
	it('shows the identifier of a book only when another has the same name', () => {
		const named = (n: number, name: string) => raw(n, { vault: { id: id(n), slug: `b${n}`, name, kind: 'group' } });
		const rows = render([named(1, 'Atas'), named(2, 'Atas'), named(3, 'Diário')]);
		expect(rows.map((r) => r.querySelector('.row-link')!.textContent)).toEqual(['Atas b1', 'Atas b2', 'Diário']);
	});

	it('without a pointer to hover, a row has its actions by name behind "…", and `m` stays the page\'s', () => {
		vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
		const rows = render([raw(1), raw(2, { direct: null, groups: viaGroup }), raw(3, { owner: true })]);
		const more = (r: Element) => r.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
		expect(more(rows[0])!.getAttribute('aria-label')).toBe('Ações de b1');
		expect(rows.map((r) => [...r.querySelectorAll('[role="menuitem"]')].map(textOf))).toEqual([['Mudar papel', 'Remover'], ['Dar papel'], []]);
		expect(more(rows[2])).toBeNull();
		// What the titles say is in the same list as text, also on a row with nothing to do.
		expect(rows[0].querySelector('dialog .about')!.textContent).toBe('direto · Papel: Editor');
		expect(rows[2].querySelector('button[aria-haspopup="dialog"]')!.getAttribute('aria-label')).toBe('Detalhes de b3');
		expect(document.querySelector('tbody [data-key~="m"]')).toBeNull();
	});

	it('the whole row opens the book, but not a click on a control in it', () => {
		const row = render([raw(1)])[0];
		const opened = vi.fn((e: Event) => e.preventDefault());
		row.querySelector('a[href^="/cofres/"]')!.addEventListener('click', opened);
		row.querySelector<HTMLElement>('td.why')!.click();
		expect(opened).toHaveBeenCalledTimes(1);
		press(row, 'Remover');
		expect(opened).toHaveBeenCalledTimes(1);
	});

	it('one\'s own account: only leaving; a disabled one: no adding; a token: nothing', () => {
		const two = [raw(1), raw(2, { direct: null, groups: viaGroup })];
		expect(render(two, { uid: ME }).map(labels)).toEqual([['Remover'], []]);
		clear();
		expect(render(two, { state: 'disabled' }).map(labels)).toEqual([['Mudar papel', 'Remover'], []]);
		clear();
		expect(render(two, { self: null }).map(labels)).toEqual([[], []]);
	});

	it('reads the roles of the chosen book, and says when it could not', async () => {
		vi.stubGlobal('fetch', async (u: string) => (u.endsWith(id(1)) ? new Response(JSON.stringify({ roles: ROLES })) : new Response('', { status: 500 })));
		const rows = render([raw(1), raw(2)]);
		press(rows[0], 'Mudar papel');
		await new Promise((r) => setTimeout(r, 5));
		flushSync();
		expect(openDialog().querySelectorAll('.role')).toHaveLength(3);
		press(openDialog(), 'Cancelar');
		press(rows[1], 'Mudar papel');
		await new Promise((r) => setTimeout(r, 5));
		flushSync();
		expect(openDialog().querySelector('[role=alert]')!.textContent).toContain('Não deu para ler os papéis');
	});

	it('removal names the group that still gives access', () => {
		press(render([raw(1, { groups: viaGroup })])[0], 'Remover');
		expect(openDialog().textContent).toContain('Continua com acesso a este livro por Engenharia');
	});
});

it('giving a person one more book: never oneself, a disabled account or from a token', () => {
	expect(mayGive(ME, { id: BIA, state: 'locked' })).toBe(true);
	expect(mayGive(ME, { id: ME, state: 'active' })).toBe(false);
	expect(mayGive(ME, { id: BIA, state: 'disabled' })).toBe(false);
	expect(mayGive(null, { id: BIA, state: 'active' })).toBe(false);
});

describe('roleChoices', () => {
	it('narrows for a disabled account, never to a role that manages', () => {
		const { roles } = decodeMembers({ members: [], roles: [...ROLES, role(id(0), 'Porteiro', 'read', true)] });
		expect(roleChoices(roles, EDITOR, true).map((r) => r.name)).toEqual(['Editor', 'Viewer']);
		expect(roleChoices(roles, null, true)).toEqual([]);
		expect(roleChoices(roles, EDITOR, false)).toHaveLength(4);
	});
});
