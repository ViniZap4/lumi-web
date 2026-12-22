import { afterEach, describe, expect, it, vi } from 'vitest';
import { actions as overviewActions, load as overviewLoad } from '../routes/(painel)/+page.server.ts';
import { actions as usersActions } from '../routes/(painel)/usuarios/+page.server.ts';
import { load as peopleLoad } from '../routes/(painel)/usuarios/+layout.server.ts';
import { ORDER_MS } from '#lib/shelf.ts';
import { load as shelfLoad } from '../routes/(painel)/cofres/+layout.server.ts';
import { load as groupsLoad } from '../routes/(painel)/grupos/+layout.server.ts';
import { actions as userActions } from '../routes/(painel)/usuarios/[id]/+page.server.ts';
import { actions as vaultActions, load as vaultLoad } from '../routes/(painel)/cofres/[id]/+page.server.ts';
import { actions as inviteActions } from '../routes/(painel)/convites/+page.server.ts';
import { load as auditLoad } from '../routes/(painel)/auditoria/+page.server.ts';
import { GET as exportAudit } from '../routes/(painel)/auditoria/exportar/+server.ts';
import { USER_ID, VAULT_ID, fakeApi, json, noContent, status, user, vault } from './fake-api.ts';
import { actionEvent, outcome } from './event.ts';

type Any = (e: never) => unknown;
const run = (fn: unknown, ev: unknown) => outcome(() => (fn as Any)(ev as never));
const empty = { items: [], more: false, next: null };
const INVITE = 'ab'.repeat(32);

function invite(over: Record<string, unknown> = {}) {
	return {
		id: INVITE,
		vault: { id: VAULT_ID, slug: 'diario', name: 'Diário' },
		inviter: { id: USER_ID, username: 'ana' },
		role: { id: '22222222-3333-4444-8555-666666666666', name: 'Editor' },
		email_hint: null,
		max_uses: 3,
		use_count: 1,
		state: 'active',
		expires_at: '2099-01-01T00:00:00Z',
		created_at: '2026-11-01T10:00:00Z',
		revoked_at: null,
		...over
	};
}

function entry(id: number, over: Record<string, unknown> = {}) {
	return { id, created_at: '2026-11-01T10:00:00Z', action: 'auth.login', user_id: null, vault_id: null, ip: null, user_agent: null, payload: null, ...over };
}

afterEach(() => vi.unstubAllGlobals());

describe('overview', () => {
	it('keeps the page up when a side panel fails', async () => {
		fakeApi({
			'GET /status': () => json(status()),
			'GET /audit': () => json({ error: 'internal' }, 500),
			'GET /users': () => json(empty),
			'GET /vaults': () =>
				json({ items: [vault({ id: VAULT_ID, crdt_bytes: 10 }), vault({ id: USER_ID, slug: 'big', crdt_bytes: 99 })], more: false, next: null })
		});
		const r = await run(overviewLoad, actionEvent({ path: '/' }));
		const data = r.value as { status: { dbLatencyMs: number }; changes: unknown; names: { books: unknown } };
		expect(data.status.dbLatencyMs).toBe(1.25);
		expect(data.changes).toBeNull();
		expect(data.names.books).toEqual({});
	});

	it('names who a change happened to and who made it, also when a panel session did', async () => {
		const [ANA, BIA, SESSION, API] = [1, 2, 3, 4].map((n) => `0000000${n}-0000-4000-8000-000000000000`);
		const base = { 'GET /status': () => json(status()), 'GET /vaults': () => json(empty) };
		const token = { id: SESSION, name: 'session', state: 'active', created_at: '2026-11-01T10:00:00Z', last_used_at: null, expires_at: '2099-01-01T00:00:00Z', revoked_at: null, current: true, kind: 'session', user: { id: ANA, username: 'ana' } };
		fakeApi({
			...base,
			'GET /audit': () => json({ entries: [
				entry(3, { action: 'admin.user.disable', user_id: BIA, payload: { actor: 'admin', token_id: SESSION, token_name: 'session', username: 'bia' } }),
				entry(4, { action: 'org.update', payload: { actor: 'admin', token_id: API } }),
				entry(2, { action: 'member.remove', user_id: ANA, payload: { actor: 'admin', token_id: SESSION, via: 'admin', member_user_id: BIA } })
			], more: false, next: null }),
			'GET /users': () => json({ items: [user({ id: ANA, username: 'ana', display_name: 'Ana' }), user({ id: BIA, username: 'bia', display_name: '' })], more: false, next: null }),
			'GET /tokens': () => json({ items: [token, { ...token, id: API, name: 'backup', current: false, kind: 'token', user: null }], more: false, next: null })
		});
		const r = await run(overviewLoad, actionEvent({ path: '/' }));
		expect(r.value).toMatchObject({ changes: [{ subject: BIA, by: ANA, credential: null }, { subject: null, by: null, credential: 'backup' }, { subject: BIA, by: ANA }], names: { people: { [ANA]: 'Ana', [BIA]: 'bia' } }, scanned: null });
	});

	it('looks past the newest rows for access changes, three pages at most', async () => {
		let page = 0;
		const api = fakeApi({
			'GET /status': () => json(status()),
			'GET /users': () => json(empty), 'GET /vaults': () => json(empty), 'GET /tokens': () => json(empty),
			'GET /audit': () => json({ entries: [entry(100 - ++page * 10, page === 2 ? { action: 'policy.set' } : {})], more: true, next: 'x' })
		});
		const r = await run(overviewLoad, actionEvent({ path: '/' }));
		expect(r.value).toMatchObject({ changes: [{ action: 'policy.set' }], scanned: 3 });
		expect(api.calls.filter((c) => c.url.pathname.endsWith('/audit')).map((c) => c.url.searchParams.get('before'))).toEqual([null, '90', '80']);
	});
});

describe('unlocking from the overview', () => {
	it('takes only an account id, and asks the API once', async () => {
		const api = fakeApi({ [`POST /users/${USER_ID}/unlock`]: () => noContent() });
		const bad = await run(overviewActions.unlock, actionEvent({ path: '/', form: { user: '../tokens' } }));
		expect(bad.value).toMatchObject({ status: 400 });
		expect(api.calls).toHaveLength(0);
		const ok = await run(overviewActions.unlock, actionEvent({ path: '/', form: { user: USER_ID } }));
		expect(ok.value).toMatchObject({ ok: true });
		expect(api.calls).toHaveLength(1);
	});
});

describe('users', () => {
	it('passes the search and the state filter to the API, and drops unknown states', async () => {
		const api = fakeApi({ 'GET /users': () => json(empty) });
		const list = { route: { id: '/(painel)/usuarios' } };
		await run(peopleLoad, { ...actionEvent({ path: '/usuarios?busca=%20an%20&estado=locked' }), ...list });
		await run(peopleLoad, { ...actionEvent({ path: '/usuarios?estado=root' }), ...list });
		expect(api.calls[0].url.searchParams.get('q')).toBe('an');
		expect(api.calls[0].url.searchParams.get('state')).toBe('locked');
		expect(api.calls[1].url.searchParams.has('state')).toBe(false);
	});

	it('beside a person the list keeps what it showed, and the search of that page is not its own', async () => {
		const api = fakeApi({ 'GET /users': () => json(empty) });
		const beside = { route: { id: '/(painel)/usuarios/[id]' } };
		const path = `/usuarios/${USER_ID}`;
		const r = await run(peopleLoad, { ...actionEvent({ path: `${path}?busca=livro&lista=${encodeURIComponent('busca=an&estado=locked&x=1')}` }), ...beside });
		expect(api.calls[0].url.searchParams.get('q')).toBe('an');
		expect(api.calls[0].url.searchParams.get('state')).toBe('locked');
		expect(r.value).toMatchObject({ people: { q: 'an', state: 'locked', query: 'busca=an&estado=locked' } });
		// Whatever the address carries is checked like the list's own.
		await run(peopleLoad, { ...actionEvent({ path: `${path}?lista=${encodeURIComponent('estado=root&apos=../x')}` }), ...beside });
		expect([...api.calls[1].url.searchParams.keys()]).toEqual(['limit']);
	});

	it('the books keep their search beside a book, and the groups ask for no tree without an organization', async () => {
		const api = fakeApi({ 'GET /vaults': () => json(empty) });
		const at = (id: string, path: string) => ({ ...actionEvent({ path }), route: { id } });
		const beside = await run(shelfLoad, at('/(painel)/cofres/[id]', `/cofres/${VAULT_ID}?busca=x&lista=${encodeURIComponent('busca=di')}`));
		const shelf = (beside.value as { shelf: unknown }).shelf;
		expect(shelf).toBeInstanceOf(Promise);
		expect(await shelf).toMatchObject({ q: 'di', query: 'busca=di' });
		expect(api.calls[0].url.searchParams.get('q')).toBe('di');
		const none = await run(groupsLoad, at('/(painel)/grupos', '/grupos'));
		expect(none.value).toEqual({ groups: { hasOrg: false, tree: [], failed: false } });
		expect(api.calls.map((c) => c.url.pathname)).not.toContain('/admin/v1/groups/tree');
	});

	it('a list that fails takes down its own page, never the one open beside it', async () => {
		const down = () => json({ error: 'internal' }, 500);
		fakeApi({ 'GET /users': down, 'GET /vaults': down, 'GET /org': down });
		const lists = [[peopleLoad, 'usuarios', 'people'], [shelfLoad, 'cofres', 'shelf'], [groupsLoad, 'grupos', 'groups']] as const;
		for (const [load, area, key] of lists) {
			const at = (id: string, path: string) => ({ ...actionEvent({ path }), route: { id } });
			expect((await run(load, at(`/(painel)/${area}`, `/${area}`))).error).toBeDefined();
			const beside = await run(load, at(`/(painel)/${area}/[id]`, `/${area}/${USER_ID}`));
			expect(await (beside.value as Record<string, unknown>)[key]).toMatchObject({ failed: true });
		}
	});

	it('an order reads the books in one go and sorts them; by name the server pages them', async () => {
		const book = (n: number, crdt_bytes: number, last_change_at: string | null) => vault({ id: `0000000${n}-0000-4000-8000-000000000000`, slug: `b${n}`, crdt_bytes, last_change_at });
		const first = [book(1, 10, null), book(2, 30, '2026-12-01T00:00:00Z')];
		const api = fakeApi({ 'GET /vaults': (r) => json(r.url.searchParams.get('after') ? { items: [book(3, 20, '2026-12-02T00:00:00Z')], more: false, next: null } : { items: first, more: true, next: 'c2' }) });
		const at = (path: string) => ({ ...actionEvent({ path }), route: { id: '/(painel)/cofres' } });
		const shelf = async (path: string) => ((await run(shelfLoad, at(path))).value as { shelf: { items: { slug: string }[]; next: string | null; query: string; order: string } }).shelf;
		const size = await shelf('/cofres?ordem=tamanho&busca=x&apos=c2');
		expect(size.items.map((v) => v.slug)).toEqual(['b2', 'b3', 'b1']);
		expect(size).toMatchObject({ next: null, order: 'tamanho', query: 'busca=x&ordem=tamanho', cut: null });
		expect(api.calls.map((c) => [c.url.searchParams.get('q'), c.url.searchParams.get('after'), c.url.searchParams.get('limit')])).toEqual([['x', null, '200'], ['x', 'c2', '200']]);
		expect((await shelf('/cofres?ordem=mudanca')).items.map((v) => v.slug)).toEqual(['b3', 'b2', 'b1']);
		const calls = api.calls.length;
		expect(await shelf('/cofres?ordem=../x')).toMatchObject({ order: 'nome', next: 'c2', query: '' });
		expect(api.calls.length - calls).toBe(1);
	});
	it('by name the books that fit on a page go by the name shown, and more than that by identifier', async () => {
		const books = [vault({ slug: 'a', name: 'zebra' }), vault({ slug: 'b', name: 'Árvore 10' }), vault({ slug: 'c', name: 'árvore 2' }), vault({ slug: 'd', name: '' })];
		const names = async (next: string | null) => {
			fakeApi({ 'GET /vaults': () => json({ items: books, more: next !== null, next }) });
			const r = await run(shelfLoad, { ...actionEvent({ path: '/cofres' }), route: { id: '/(painel)/cofres' } });
			const { items, named } = (r.value as { shelf: { items: { slug: string }[]; named: boolean } }).shelf;
			return [items.map((v) => v.slug).join(''), named];
		};
		expect(await names(null)).toEqual(['cbda', true]);
		expect(await names('c2')).toEqual(['abcd', false]);
	});

	it('asks for no further page once the browser has left', async () => {
		const left = new AbortController();
		const api = fakeApi({
			'GET /vaults': () => {
				if (api.calls.length === 2) left.abort();
				return json({ items: [vault()], more: true, next: 'more' });
			}
		});
		const ev = actionEvent({ path: `/cofres/${VAULT_ID}?lista=ordem%3Dtamanho` });
		const request = new Request(ev.url, { signal: left.signal });
		const r = await run(shelfLoad, { ...ev, request, route: { id: '/(painel)/cofres/[id]' } });
		await (r.value as { shelf: Promise<unknown> }).shelf;
		expect(api.calls).toHaveLength(2);
	});

	it('one time limit holds for a whole order: what was read by then is shown, with more after it', async () => {
		const limit = new AbortController();
		const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => (ms === ORDER_MS ? limit.signal : new AbortController().signal));
		try {
			const api = fakeApi({
				'GET /vaults': () => {
					if (api.calls.length === 1) return json({ items: [vault()], more: true, next: 'more' });
					limit.abort();
					throw new DOMException('late', 'TimeoutError');
				}
			});
			const r = await run(shelfLoad, { ...actionEvent({ path: '/cofres?ordem=tamanho' }), route: { id: '/(painel)/cofres' } });
			expect(api.calls).toHaveLength(2);
			expect(r.value).toMatchObject({ shelf: { failed: false, cut: { of: 1, more: true } } });
		} finally {
			timeout.mockRestore();
		}
	});

	it('an order stops after a fixed number of pages, and says there are more', async () => {
		const api = fakeApi({ 'GET /vaults': () => json({ items: [vault()], more: true, next: 'more' }) });
		const r = await run(shelfLoad, { ...actionEvent({ path: '/cofres?ordem=tamanho' }), route: { id: '/(painel)/cofres' } });
		expect(api.calls).toHaveLength(5);
		expect(r.value).toMatchObject({ shelf: { cut: { of: 5, more: true } } });
	});

	it('creates a user with a generated password and returns it once', async () => {
		const api = fakeApi({ 'POST /users': () => json(user(), 201) });
		const r = await run(usersActions.create, actionEvent({ path: '/usuarios', form: { username: 'Ana', mode: 'gerar' } }));
		const data = r.value as { ok: boolean; generated: string; created: { id: string } };
		expect(data.ok).toBe(true);
		expect(data.created.id).toBe(USER_ID);
		expect((api.calls[0].body as { password: string }).password).toBe(data.generated);
		expect((api.calls[0].body as { username: string }).username).toBe('ana');
	});

	it('resets a password to a generated one, or to a typed pair that matches', async () => {
		const api = fakeApi({ [`POST /users/${USER_ID}/password`]: () => noContent() });
		const gen = await run(userActions.password, actionEvent({ path: `/usuarios/${USER_ID}`, params: { id: USER_ID }, form: { mode: 'gerar' } }));
		expect((gen.value as { generated: string }).generated).toBe((api.calls[0].body as { password: string }).password);
		const typed = await run(userActions.password, actionEvent({ path: `/usuarios/${USER_ID}`, params: { id: USER_ID }, form: { mode: 'definir', password: 'senha-longa-1', password_repeat: 'senha-longa-1' } }));
		expect(typed.value).toMatchObject({ ok: true, generated: null });
		const mismatch = await run(userActions.password, actionEvent({ path: `/usuarios/${USER_ID}`, params: { id: USER_ID }, form: { mode: 'definir', password: 'senha-longa-1', password_repeat: 'x' } }));
		expect(mismatch.value).toMatchObject({ status: 400 });
		expect(api.calls).toHaveLength(2);
	});

	it('ends every session of a user and says how many', async () => {
		const api = fakeApi({ [`DELETE /users/${USER_ID}/sessions`]: () => json({ revoked: 3 }) });
		const r = await run(userActions.logoutAll, actionEvent({ path: `/usuarios/${USER_ID}`, params: { id: USER_ID } }));
		expect(r.value).toEqual({ ok: true, message: '3 sessões encerradas.' });
		expect(api.calls[0].method).toBe('DELETE');
	});
});

describe('vaults and invites', () => {
	it('loads members, invites and activity for a vault', async () => {
		fakeApi({
			[`GET /vaults/${VAULT_ID}`]: () => json(vault()),
			'GET /federations': () => json(empty),
			[`GET /vaults/${VAULT_ID}/members`]: () =>
				json({
					members: [{ user: { id: USER_ID, username: 'ana' }, display_name: 'Ana', role: { id: VAULT_ID, name: 'Admin' }, owner: true, joined_at: 'x' }],
					roles: [{ id: VAULT_ID, name: 'Admin', seed: true, members: 1 }]
				}),
			'GET /invites': () => json({ items: [invite()], more: false, next: null }),
			'GET /audit': () => json({ entries: [entry(1)], more: false, next: null })
		});
		const r = await run(vaultLoad, actionEvent({ path: `/cofres/${VAULT_ID}`, params: { id: VAULT_ID } }));
		const data = r.value as { members: unknown[]; invites: { id: string }[]; activity: { rows: unknown[] } };
		expect(data.members).toHaveLength(1);
		expect(data.invites[0].id).toBe(INVITE);
		expect(data.activity.rows).toHaveLength(1);
	});

	it('revokes an invite by its hash id, and refuses anything else without calling the API', async () => {
		const api = fakeApi({ [`DELETE /invites/${INVITE}`]: () => noContent() });
		const bad = await run(inviteActions.revoke, actionEvent({ path: '/convites', form: { invite: '../tokens' } }));
		expect(bad.value).toMatchObject({ status: 400 });
		expect(api.calls).toHaveLength(0);
		const ok = await run(vaultActions.revokeInvite, actionEvent({ path: `/cofres/${VAULT_ID}`, params: { id: VAULT_ID }, form: { invite: INVITE } }));
		expect(ok.value).toMatchObject({ ok: true });
		expect(api.calls[0].url.pathname).toBe(`/admin/v1/invites/${INVITE}`);
	});

	it('rejects an invite payload that carries no valid hash id', async () => {
		fakeApi({
			[`GET /vaults/${VAULT_ID}`]: () => json(vault()),
			'GET /federations': () => json(empty),
			[`GET /vaults/${VAULT_ID}/members`]: () => json({ members: [], roles: [] }),
			'GET /invites': () => json({ items: [invite({ id: 'raw-secret-token' })], more: false, next: null }),
			'GET /audit': () => json({ entries: [], more: false, next: null })
		});
		const r = await run(vaultLoad, actionEvent({ path: `/cofres/${VAULT_ID}`, params: { id: VAULT_ID } }));
		expect((r.value as { invites: unknown }).invites).toBeNull();
	});
});

describe('audit', () => {
	it('resolves a username to its id before asking for the log, and sends the date range', async () => {
		const api = fakeApi({
			'GET /users': () => json({ items: [user({ username: 'anabela', id: VAULT_ID }), user()], more: false, next: null }),
			'GET /audit': () => json({ entries: [entry(2)], more: false, next: null })
		});
		const r = await run(auditLoad, actionEvent({ path: '/auditoria?usuario=ana&de=2026-11-01&acao=auth.*' }));
		expect((r.value as { userLabel: string }).userLabel).toBe('ana');
		const q = api.calls[1].url.searchParams;
		expect(q.get('user')).toBe(USER_ID);
		expect(q.get('since')).toBe('2026-11-01T00:00:00-03:00');
		expect(q.get('action')).toBe('auth.*');
	});

	it('shows an empty log for a username that does not exist, without querying the log', async () => {
		const api = fakeApi({ 'GET /users': () => json(empty) });
		const r = await run(auditLoad, actionEvent({ path: '/auditoria?usuario=ninguem' }));
		expect(r.value).toMatchObject({ entries: [], unknown: ['usuario'] });
		expect(api.calls.map((c) => c.url.pathname)).toEqual(['/admin/v1/users']);
	});

	it('one search text finds a person, a book or an action, and asks when it could be several', async () => {
		const people = (n: number) => () => json({ items: [user(), user({ id: VAULT_ID, username: 'anabela' })].slice(0, n), more: false, next: null });
		fakeApi({ 'GET /users': people(1), 'GET /vaults': () => json(empty) });
		const one = await run(auditLoad, actionEvent({ path: '/auditoria?busca=an&de=2026-11-01' }));
		expect(one.redirect?.location).toBe(`/auditoria?de=2026-11-01&usuario=${USER_ID}`);
		fakeApi({ 'GET /users': people(2), 'GET /vaults': () => json(empty), 'GET /audit': () => json({ entries: [], more: false, next: null }) });
		const many = await run(auditLoad, actionEvent({ path: '/auditoria?busca=an' }));
		expect((many.value as { suggestions: { id: string }[] }).suggestions.map((s) => s.id)).toEqual(['@ana', '@anabela']);
		const exact = await run(auditLoad, actionEvent({ path: '/auditoria?busca=@ana' }));
		expect(exact.redirect?.location).toBe(`/auditoria?usuario=${USER_ID}`);
	});

	it('the access filter reads on past other rows, stops, and says where to go on from', async () => {
		let n = 0;
		const api = fakeApi({ 'GET /users': () => json(empty), 'GET /audit': () => json({ entries: [entry(1000 - ++n * 10, n === 2 ? { action: 'member.add', user_id: USER_ID } : {})], more: true, next: 'x' }) });
		const r = await run(auditLoad, actionEvent({ path: '/auditoria?escopo=access' }));
		expect(r.value).toMatchObject({ entries: [{ action: 'member.add' }], next: '950' });
		expect(api.calls.filter((c) => c.url.pathname.endsWith('/audit'))).toHaveLength(5);
		expect(api.calls.some((c) => c.url.searchParams.get('scope') === 'access')).toBe(false);
	});

	it('loses no access change between two pages of the access filter', async () => {
		const all = Array.from({ length: 120 }, (_, k) => entry(500 - k, { action: 'member.add', user_id: USER_ID }));
		fakeApi({ 'GET /users': () => json(empty), 'GET /audit': (c) => {
			const before = Number(c.url.searchParams.get('before') ?? Infinity);
			const left = all.filter((e) => e.id < before);
			return json({ entries: left.slice(0, 100), more: left.length > 100, next: null });
		} });
		const seen: number[] = [];
		for (let at: string | null = ''; at !== null; ) {
			const r = await run(auditLoad, actionEvent({ path: `/auditoria?escopo=access${at && `&antes=${at}`}` }));
			const v = r.value as { entries: { id: number }[]; next: string | null };
			seen.push(...v.entries.map((e) => e.id));
			at = v.next;
		}
		expect(seen).toEqual(all.map((e) => e.id));
	});

	it('exports only access changes under the access filter', async () => {
		fakeApi({ 'GET /audit': () => json({ entries: [entry(3), entry(2, { action: 'member.add' })], more: false, next: null }) });
		const res = (await (exportAudit as unknown as Any)(actionEvent({ path: '/auditoria/exportar?escopo=access' }) as never)) as Response;
		const text = await res.text();
		expect(text.trim().split('\r\n')).toHaveLength(2);
		expect(text).toContain('member.add');
	});

	it('marks people whose names read the same, whatever the case, spaces or invisible marks', async () => {
		const [ANA, BIA, CAIO] = [1, 2, 3].map((n) => `0000000${n}-0000-4000-8000-000000000000`);
		fakeApi({
			'GET /users': () => json({ items: [user({ id: ANA, username: 'ana', display_name: 'Ana Lima' }), user({ id: BIA, username: 'golpe', display_name: 'ana\u200b\u202e  LIMA' }), user({ id: CAIO, username: 'caio', display_name: 'Caio' })], more: false, next: null }),
			'GET /audit': () => json({ entries: [ANA, BIA, CAIO].map((id, n) => entry(9 - n, { action: 'auth.login', user_id: id })), more: false, next: null })
		});
		const r = await run(auditLoad, actionEvent({ path: '/auditoria' }));
		expect((r.value as { names: unknown }).names).toMatchObject({ handles: { [ANA]: 'ana', [BIA]: 'golpe', [CAIO]: 'caio' }, alike: [ANA, BIA] });
		// A forced direction would turn the @username beside the name around as well.
		expect(JSON.stringify((r.value as { names: unknown }).names)).not.toMatch(/[\u202a-\u202e\u2066-\u2069]/);
	});

	it('names a person past the first 200 by asking for that person', async () => {
		fakeApi({
			'GET /users': () => json({ items: [], more: true, next: 'x' }),
			[`GET /users/${USER_ID}`]: () => json(user()),
			'GET /audit': () => json({ entries: [entry(2, { user_id: USER_ID })], more: false, next: null })
		});
		const r = await run(auditLoad, actionEvent({ path: '/auditoria' }));
		expect((r.value as { names: { people: unknown } }).names.people).toEqual({ [USER_ID]: 'Ana' });
	});

	it.each([[101, true], [100, false]])('a log of %i pages: the CSV says so when it stops at the limit', async (pages, cut) => {
		let n = 0;
		fakeApi({ 'GET /audit': () => json(++n < pages ? { entries: [entry(9000 - n)], more: true, next: String(9000 - n) } : { entries: [entry(1)], more: false, next: null }) });
		const res = (await (exportAudit as unknown as Any)(actionEvent({ path: '/auditoria/exportar' }) as never)) as Response;
		const lines = (await res.text()).trim().split('\r\n');
		expect(n).toBe(100);
		expect(lines).toHaveLength(cut ? 102 : 101);
		expect(lines[lines.length - 1].startsWith('"# limite de 10 000 registros')).toBe(cut);
	});

	it('exports every page as CSV, guarded against formulas', async () => {
		const api = fakeApi({
			'GET /audit': (c) =>
				c.url.searchParams.get('before') === '5'
					? json({ entries: [entry(4, { user_agent: '=evil()' })], more: false, next: null })
					: json({ entries: [entry(6), entry(5)], more: true, next: '5' })
		});
		const ev = { ...actionEvent({ path: '/auditoria/exportar?escopo=admin' }) };
		const res = (await (exportAudit as unknown as Any)(ev as never)) as Response;
		expect(res.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
		expect(res.headers.get('Cache-Control')).toBe('no-store');
		const text = await res.text();
		const lines = text.trim().split('\r\n');
		expect(lines).toHaveLength(4);
		expect(text).toContain(`"'=evil()"`);
		expect(api.calls.every((c) => c.url.searchParams.get('scope') === 'admin')).toBe(true);
	});

	it('refuses an export without a panel session', async () => {
		const api = fakeApi({});
		const r = await run(exportAudit, actionEvent({ path: '/auditoria/exportar', session: null }));
		expect(r.error?.status).toBe(401);
		expect(api.calls).toHaveLength(0);
	});
});
