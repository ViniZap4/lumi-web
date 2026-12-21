// People and roles in books, server side (SPEC-ADMIN §2.11): the two writes from the book's and the person's page, the
// 428 retry (self-add, grants and group membership included), every refusal in both languages, the loads against a new
// and an older server, and the panel's lookups. All against a fake admin API with the contract's shapes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminErrorFor, adminErrorMessage, decodeMembers, decodeUserBooks } from '#lib/admin.ts';
import { loadBundle, pt } from '#lib/i18n/index.ts';
import { sessions } from '#lib/server/sessions.ts';
import { actions as bookActions, load as bookLoad } from '../routes/(painel)/cofres/[id]/+page.server.ts';
import { actions as groupActions } from '../routes/(painel)/grupos/[id]/+page.server.ts';
import { actions as userActions, load as userLoad } from '../routes/(painel)/usuarios/[id]/+page.server.ts';
import { GET as people } from '../routes/(painel)/lookup/people/+server.ts';
import { GET as books } from '../routes/(painel)/lookup/books/+server.ts';
import { GET as rolesOf } from '../routes/(painel)/lookup/roles/+server.ts';
import { TOKEN_ID, USER_ID, VAULT_ID, fakeApi, json, noContent, user, vault } from './fake-api.ts';
import { actionEvent, outcome } from './event.ts';

const run = (fn: unknown, ev: unknown) => outcome(() => (fn as (e: never) => unknown)(ev as never));
const ANA = USER_ID;
const BIA = '7f1c2a8e-4b1d-4c3e-9a7b-1d2e3f4a5b6c';
const ADMIN = '44444444-5555-4666-8777-000000000001';
const EDITOR = '44444444-5555-4666-8777-000000000002';
const GROUP = '22222222-3333-4444-8555-666666666666';

const role = (id: string, name: string, level: string, sensitive: boolean, members = 1) => ({ id, name, seed: true, members, level, sensitive });
const ROLES = [role(ADMIN, 'Admin', 'admin', true), role(EDITOR, 'Editor', 'edit', false)];
const member = (over: Record<string, unknown> = {}) => ({
	user: { id: BIA, username: 'bia' }, display_name: 'Bia', role: { id: EDITOR, name: 'Editor' }, owner: false, joined_at: '2026-12-21T22:00:00Z', ...over
});
const userBook = (over: Record<string, unknown> = {}) => ({
	vault: { id: VAULT_ID, slug: 'diario', name: 'Diário', kind: 'group' },
	owner: false, level: 'edit', via: ['direct', 'group:eng'], ceilings: [], direct: { id: EDITOR, name: 'Editor' },
	groups: [{ group: { id: GROUP, slug: 'eng', name: 'Engenharia' }, role: { id: EDITOR, name: 'Editor' }, inherited: false }],
	org: null, managed: true, managed_reason: null, ...over
});
const person = () =>
	sessions.create('lps_' + 'B'.repeat(43), { id: TOKEN_ID, name: 'ana', expiresAt: Number.MAX_SAFE_INTEGER, kind: 'session', userId: ANA, username: 'ana' });

const MEMBER = `/vaults/${VAULT_ID}/members/${BIA}`;
const onBook = (action: unknown, form: Record<string, string>) =>
	run(action, actionEvent({ path: `/cofres/${VAULT_ID}`, params: { id: VAULT_ID }, form, session: person() }));
const onUser = (action: unknown, form: Record<string, string>) =>
	run(action, actionEvent({ path: `/usuarios/${BIA}`, params: { id: BIA }, form, session: person() }));
const paths = (api: ReturnType<typeof fakeApi>) => api.calls.map((c) => `${c.method} ${c.url.pathname.slice('/admin/v1'.length)}`);

afterEach(() => vi.unstubAllGlobals());

describe('decoders', () => {
	it('read level and sensitive, absent on an older server', () => {
		expect(decodeMembers({ members: [], roles: ROLES }).roles[0]).toMatchObject({ level: 'admin', sensitive: true });
		expect(decodeMembers({ members: [], roles: [{ id: ADMIN, name: 'Admin', seed: true, members: 1 }] }).roles[0]).toMatchObject({ level: null, sensitive: null });
	});
	it('read a person\'s books, unmanaged ones with their reason', () => {
		const out = decodeUserBooks({ items: [userBook(), userBook({ managed: false, managed_reason: 'mirror', org: { role: { id: ADMIN, name: 'Admin' } } })], next_cursor: 'abc' });
		expect(out.next).toBe('abc');
		expect(out.items[0]).toMatchObject({ unmanaged: null, org: null, groups: [{ group: { slug: 'eng' }, inherited: false }] });
		expect(out.items[1]).toMatchObject({ unmanaged: 'mirror', org: { name: 'Admin' } });
		expect(() => decodeUserBooks({ items: [userBook({ managed: false, managed_reason: null })], next_cursor: null })).toThrow();
	});
});

describe('set a role', () => {
	it('from the book: one PUT with the role, and the answer names the person and the role', async () => {
		const api = fakeApi({ [`PUT ${MEMBER}`]: () => json(member(), 201) });
		const r = await onBook(bookActions.member, { user: BIA, role_id: EDITOR });
		expect(r.value).toEqual({ ok: true, message: 'bia agora tem o papel Editor. Vale em até 5 s.' });
		expect(api.calls).toHaveLength(1);
		expect(api.calls[0].body).toEqual({ role_id: EDITOR });
	});
	it('from the person: the same write', async () => {
		const api = fakeApi({ [`PUT ${MEMBER}`]: () => json(member()) });
		expect((await onUser(userActions.bookRole, { vault: VAULT_ID, role_id: EDITOR })).value).toMatchObject({ ok: true });
		expect(paths(api)).toEqual([`PUT ${MEMBER}`]);
	});
	it.each([{ user: '', role_id: EDITOR }, { user: BIA, role_id: '' }, { user: '../x', role_id: EDITOR }])('never sends %o', async (form) => {
		const api = fakeApi({});
		expect((await onBook(bookActions.member, form)).value).toMatchObject({ status: 400, data: { message: pt.members.invalid } });
		expect(api.calls).toHaveLength(0);
	});
});

describe('remove', () => {
	const after = (left: unknown[]) => ({
		[`DELETE ${MEMBER}`]: () => noContent(),
		[`GET /users/${BIA}`]: () => json(user({ id: BIA, username: 'bia' })),
		[`GET /vaults/${VAULT_ID}`]: () => json(vault()),
		[`GET /users/${BIA}/books`]: () => json({ items: left, next_cursor: null })
	});
	it('says who still gets in through a group or the organization', async () => {
		fakeApi(after([userBook({ direct: null, org: { role: { id: EDITOR, name: 'Editor' } } })]));
		expect((await onBook(bookActions.removeMember, { user: BIA })).value).toEqual({
			ok: true, message: 'bia não tem mais papel direto em diario, mas continua com acesso por Engenharia, toda a organização.'
		});
	});
	it('says the person left when nothing else gives access', async () => {
		fakeApi(after([]));
		expect((await onUser(userActions.bookRemove, { vault: VAULT_ID })).value).toEqual({ ok: true, message: 'bia saiu de diario.' });
	});
	it('stays a success when that second read fails', async () => {
		fakeApi({ [`DELETE ${MEMBER}`]: () => noContent() });
		expect((await onBook(bookActions.removeMember, { user: BIA })).value).toEqual({ ok: true, message: pt.members.removal.unknown });
	});
});

describe('428 step_up_required: every caller asks for the password and sends the change again', () => {
	const grantAnswer = { id: ADMIN, subject_kind: 'group', subject_id: GROUP, role_id: ADMIN, role: 'Admin', no_inherit: false, created_at: 'x', group: { slug: 'eng', name: 'Eng' } };
	const cases: [string, unknown, Record<string, string>, string, () => Response, string][] = [
		['member', bookActions.member, { user: BIA, role_id: ADMIN }, `PUT ${MEMBER}`, () => json(member()), 'cofres'],
		['removeMember', bookActions.removeMember, { user: BIA }, `DELETE ${MEMBER}`, noContent, 'cofres'],
		['bookRole', userActions.bookRole, { vault: VAULT_ID, role_id: ADMIN }, `PUT ${MEMBER}`, () => json(member()), 'usuarios'],
		['bookRemove', userActions.bookRemove, { vault: VAULT_ID }, `DELETE ${MEMBER}`, noContent, 'usuarios'],
		['selfAdd', bookActions.selfAdd, { role_id: EDITOR }, `POST /vaults/${VAULT_ID}/self-add`, noContent, 'cofres'],
		['grant', bookActions.grant, { subject_kind: 'group', subject_id: GROUP, role_id: ADMIN }, `PUT /vaults/${VAULT_ID}/grants`, () => json(grantAnswer), 'cofres'],
		['deleteGrant', bookActions.deleteGrant, { grant: ADMIN }, `DELETE /vaults/${VAULT_ID}/grants/${ADMIN}`, noContent, 'cofres'],
		['group member', groupActions.member, { user: BIA, role: 'owner' }, `PUT /groups/${GROUP}/members/${BIA}`, noContent, 'grupos'],
		['group removeMember', groupActions.removeMember, { user: BIA }, `DELETE /groups/${GROUP}/members/${BIA}`, noContent, 'grupos']
	];
	it.each(cases)('%s', async (_name, action, form, route, done, area) => {
		let stepped = false;
		const api = fakeApi({
			'POST /step-up': () => {
				stepped = true;
				return json({ expires_at: 'x' });
			},
			[route]: () => (stepped ? done() : json({ error: 'step_up_required' }, 428))
		});
		const id = area === 'cofres' ? VAULT_ID : area === 'usuarios' ? BIA : GROUP;
		const send = (extra: Record<string, string>) =>
			run(action, actionEvent({ path: `/${area}/${id}`, params: { id }, form: { ...form, ...extra }, session: person() }));
		expect((await send({})).value).toMatchObject({ status: 428, data: { stepUp: true } });
		expect((await send({ stepup_password: 'pw-pw-pw-pw' })).value).toMatchObject({ ok: true });
		expect(paths(api).slice(0, 3)).toEqual([route, 'POST /step-up', route]);
		expect(api.calls[2].body).toEqual(api.calls[0].body);
	});
});

describe('refusals of the contract', () => {
	const REFUSALS: [number, Record<string, unknown>, (t: typeof pt) => string][] = [
		[400, { error: 'validation_failed', field: 'role_id' }, (t) => t.errors.field.role_id],
		[404, { error: 'not_found' }, (t) => t.members.refusals.gone],
		[404, {}, (t) => t.members.refusals.unsupported],
		[409, { error: 'book_kind' }, (t) => t.members.refusals.book_kind],
		[403, { error: 'mirror_read_only' }, (t) => t.errors.codes.mirror_read_only],
		[409, { error: 'federated' }, (t) => t.members.refusals.federated],
		[409, { error: 'self_action' }, (t) => t.errors.codes.self_action],
		[422, { error: 'unknown_role' }, (t) => t.errors.codes.unknown_role],
		[422, { error: 'unknown_user' }, (t) => t.errors.codes.unknown_user],
		[409, { error: 'owner_protected' }, (t) => t.errors.codes.owner_protected],
		[409, { error: 'sole_admin' }, (t) => t.errors.codes.sole_admin],
		[409, { error: 'conflict', detail: 'the account is disabled' }, (t) => t.errors.conflicts.accountDisabled],
		[423, { error: 'vault_archived' }, (t) => t.errors.codes.vault_archived],
		[403, { error: 'session_required' }, (t) => t.errors.sessionRequired]
	];
	it.each(REFUSALS)('%i %o has its own sentence in both languages', async (status, body, message) => {
		const en = (await loadBundle('en')) as typeof pt;
		expect(message(en)).not.toBe(message(pt));
		for (const t of [pt, en]) {
			fakeApi({ [`PUT ${MEMBER}`]: () => json(body, status) });
			const ev = actionEvent({ path: `/cofres/${VAULT_ID}`, params: { id: VAULT_ID }, form: { user: BIA, role_id: EDITOR }, session: person() });
			ev.locals.t = t;
			expect((await run(bookActions.member, ev)).value).toMatchObject({ status, data: { ok: false, message: message(t) } });
		}
	});
	it('a locked account keeps its own message next to an archived book', () => {
		expect(adminErrorMessage(adminErrorFor(423, { error: 'account_locked', retry_after: 60 }, null))).toContain('Conta bloqueada');
	});
});

describe('loads', () => {
	const bookRoutes = (over: Record<string, unknown>, roles: unknown[]) => ({
		[`GET /vaults/${VAULT_ID}`]: () => json(vault(over)),
		'GET /federations': () => json({ items: [], more: false, next: null }),
		[`GET /vaults/${VAULT_ID}/members`]: () => json({ members: [member()], roles }),
		'GET /access/matrix': () => json({ items: [{ user: ANA, vault: VAULT_ID, level: 'edit', via: ['group:eng'], ceilings: [] }] }),
		'GET /users': (c: { url: URL }) =>
			json({ items: c.url.searchParams.get('state') === 'disabled' ? [user({ id: BIA, state: 'disabled' })] : [user()], more: false, next: null })
	});
	const loadBook = async (over: Record<string, unknown> = {}, roles: unknown[] = ROLES) => {
		const api = fakeApi(bookRoutes(over, roles));
		const r = await run(bookLoad, actionEvent({ path: `/cofres/${VAULT_ID}`, params: { id: VAULT_ID }, session: person() }));
		return { api, data: r.value as Record<string, unknown> };
	};
	it('the book page reads the matrix, the disabled accounts and the names it lacks, with no organization', async () => {
		const { data } = await loadBook();
		expect(data).toMatchObject({ self: ANA, disabled: [BIA], names: [[ANA, 'ana']], matrix: [{ user: ANA }], enterprise: null });
	});
	it.each([
		['an older server', {}, [{ id: ADMIN, name: 'Admin', seed: true, members: 1 }]],
		['a personal book', { kind: 'personal' }, ROLES]
	])('%s asks for nothing more', async (_n, over, roles) => {
		const { api, data } = await loadBook(over, roles);
		expect(data).toMatchObject({ matrix: null, disabled: [], names: [] });
		expect(paths(api).filter((p) => p === 'GET /access/matrix' || p === 'GET /users')).toEqual([]);
	});
	const loadUser = async (path: string, booksRoute?: () => Response) => {
		const api = fakeApi({
			[`GET /users/${BIA}`]: () => json(user({ id: BIA, username: 'bia' })),
			'GET /sessions': () => json({ items: [], more: false, next: null }),
			'GET /vaults': () => json({ items: [], more: false, next: null }),
			...(booksRoute ? { [`GET /users/${BIA}/books`]: booksRoute } : {})
		});
		const r = await run(userLoad, actionEvent({ path, params: { id: BIA }, session: person() }));
		return { api, data: r.value as Record<string, unknown> };
	};
	it('the person page passes the filter and the cursor on', async () => {
		const { api, data } = await loadUser(`/usuarios/${BIA}?busca=dia&apos=c1`, () => json({ items: [userBook()], next_cursor: 'c2' }));
		expect(data).toMatchObject({ q: 'dia', self: ANA, books: { next: 'c2', items: [{ vault: { slug: 'diario' } }] } });
		const q = api.calls.find((c) => c.url.pathname.endsWith('/books'))!.url.searchParams;
		expect([q.get('q'), q.get('cursor'), q.get('limit')]).toEqual(['dia', 'c1', '25']);
	});
	it('an older server keeps the plain list; a failure is not mistaken for one', async () => {
		expect((await loadUser(`/usuarios/${BIA}`)).data.books).toBeNull();
		expect((await loadUser(`/usuarios/${BIA}`, () => json({ error: 'internal' }, 500))).data.books).toBe('failed');
	});
});

describe('lookups', () => {
	const get = async (fn: unknown, path: string) => ((await run(fn, actionEvent({ path, session: person() }))).value as Response).json();
	it('find people, disabled ones marked', async () => {
		fakeApi({ 'GET /users': () => json({ items: [user({ id: BIA, username: 'bia', display_name: 'Bia', state: 'disabled' }), user()], more: false, next: null }) });
		expect(await get(people, '/lookup/people?busca=a')).toEqual({
			items: [{ id: BIA, title: 'bia', sub: 'Bia', block: 'disabled' }, { id: ANA, title: 'ana', sub: 'Ana', block: null }]
		});
	});
	it('find books, never personal ones, followers with the reason', async () => {
		const fed = (mode: string) => ({ role: 'follower', active_links: 1, mode, publish: false });
		fakeApi({ 'GET /vaults': () => json({ items: [vault(), vault({ kind: 'personal' }), vault({ federation: fed('mirror') }), vault({ federation: fed('replica') })], more: false, next: null }) });
		const out = (await get(books, '/lookup/books?busca=d')) as { items: { block: string | null }[] };
		expect(out.items.map((b) => b.block)).toEqual([null, 'mirror', 'federated']);
	});
	it('an empty search asks nothing', async () => {
		const api = fakeApi({});
		expect(await get(people, '/lookup/people?busca=')).toEqual({ items: [] });
		expect(api.calls).toHaveLength(0);
	});
	it('read one book\'s roles and refuse a malformed id', async () => {
		fakeApi({ [`GET /vaults/${VAULT_ID}/members`]: () => json({ members: [], roles: ROLES }) });
		expect(await get(rolesOf, `/lookup/roles?vault=${VAULT_ID}`)).toMatchObject({ roles: [{ name: 'Admin', level: 'admin' }, { name: 'Editor' }] });
		expect((await run(rolesOf, actionEvent({ path: '/lookup/roles?vault=x', session: person() }))).error?.status).toBe(400);
	});
});
