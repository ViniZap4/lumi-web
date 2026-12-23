// Access requests and domain rules: every refusal of the server in words, what is sent, and a server without them.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pt } from '#lib/i18n/index.ts';
import { messages as said } from '#lib/i18n/catalog/requests.ts';
import { decodeRequests } from '#lib/access-requests.ts';
import { asciiDomain, decodeProvider } from '#lib/providers.ts';
import { features, forgetFeatures, panelInfo } from '#lib/server/features.ts';
import { actions, load } from '../routes/(painel)/pedidos/+page.server.ts';
import { actions as provider } from '../routes/(painel)/provedores/[id]/+page.server.ts';
import { USER_ID, fakeApi, json, noContent } from './fake-api.ts';
import { actionEvent, outcome } from './event.ts';

type Any = (e: never) => unknown;
const X = '55555555-6666-4777-8888-999999999999';
const G = '66666666-6666-4777-8888-999999999999';
const t = pt.requests;
const p = pt.providers;
const request = (over: Record<string, unknown> = {}) => ({
	id: X, provider: { id: G, slug: 'microsoft', display_name: 'Microsoft', icon: 'microsoft' }, email: 'bia@exemplo.com', email_verified: true, domain: 'exemplo.com',
	name: 'Bia Souza', suggested_username: 'bia.souza', subject_hint: '…9f3a', attempts: 2, first_seen_at: '2026-12-21T10:00:00Z', last_seen_at: '2026-12-22T10:00:00Z',
	state: 'pending', link: null, candidates: [], ...over
});
const page = (items: unknown[], total = items.length) => ({ items, next_cursor: null, pending_total: total });
const run = async (action: unknown, form: Record<string, string>, id?: string) => (await outcome(() => (action as Any)(actionEvent({ path: '/', params: id ? { id } : {}, form }) as never))).value as { status?: number; data?: Record<string, unknown> } & Record<string, unknown>;
afterEach(() => {
	vi.unstubAllGlobals();
	forgetFeatures();
});

describe('refusals of a decision', () => {
	const REFUSED: [number, Record<string, string>, string, string?][] = [
		[404, { error: 'not_found' }, t.errors.gone],
		[409, { error: 'request_not_pending' }, t.errors.request_not_pending],
		[409, { error: 'provider_disabled' }, t.errors.provider_disabled],
		[409, { error: 'username_taken' }, t.errors.username_taken, 'username'],
		[409, { error: 'username_reserved' }, t.errors.username_reserved, 'username'],
		[409, { error: 'username_exhausted' }, t.errors.username_exhausted, 'username'],
		[409, { error: 'identity_in_use' }, t.errors.identity_in_use],
		[409, { error: 'server_admin_links_itself' }, t.errors.server_admin_links_itself, 'user'],
		[409, { error: 'user_has_identity' }, t.errors.user_has_identity, 'user'],
		[409, { error: 'user_disabled' }, t.errors.user_disabled, 'user'],
		[409, { error: 'algo_novo' }, t.errors.conflict],
		[422, { error: 'unknown_group' }, t.errors.unknown_group, 'group'],
		[422, { error: 'unknown_user' }, t.errors.unknown_user, 'user'],
		[422, { error: 'invalid', detail: 'username' }, t.errors.username_invalid, 'username'],
		[422, { error: 'invalid', detail: '<b>x</b>' }, t.errors.invalid],
		[400, { error: 'validation_failed' }, t.errors.invalid]
	];
	for (const [status, body, message, about] of REFUSED) {
		it(`${status} ${body.error}${body.detail ? ` (${body.detail})` : ''}`, async () => {
			fakeApi({ [`POST /sso/requests/${X}/approve`]: () => json(body, status), [`POST /sso/requests/${X}/link`]: () => json(body, status) });
			for (const r of [await run(actions.approve, { request: X, username: 'bia' }), await run(actions.link, { request: X, user: USER_ID })]) {
				expect(r).toMatchObject({ status, data: { ok: false, message, ...(about ? { field: about } : {}) } });
				expect(JSON.stringify(r)).not.toContain('<b>');
			}
		});
	}
	it('each has its own sentence', () => {
		const all = Object.values(said.errors);
		expect(new Set(all).size).toBe(all.length);
	});
});

describe('decisions', () => {
	it('approves with the name only when it was changed, and the groups', async () => {
		const api = fakeApi({ [`POST /sso/requests/${X}/approve`]: () => json({ user: { id: USER_ID, username: 'bia.souza2' } }) });
		expect(await run(actions.approve, { request: X, username: 'bia.souza', suggested: 'bia.souza' })).toMatchObject({ ok: true, message: 'Conta bia.souza2 criada.' });
		await run(actions.approve, { request: X, username: 'Bia', suggested: 'bia.souza', group: G });
		expect(api.calls.map((c) => c.body)).toEqual([{}, { username: 'bia', group_ids: [G] }]);
	});
	it('sends nothing for a name, a group or a user that cannot be', async () => {
		const api = fakeApi({});
		expect(await run(actions.approve, { request: X, username: 'bia souza' })).toMatchObject({ data: { message: t.errors.username_invalid, field: 'username' } });
		expect(await run(actions.approve, { request: X, username: 'bia', group: 'x' })).toMatchObject({ data: { message: t.errors.unknown_group } });
		expect(await run(actions.link, { request: X, user: 'other' })).toMatchObject({ data: { message: t.link.pick, field: 'user' } });
		expect(await run(actions.block, { request: '../users' })).toMatchObject({ data: { message: t.errors.gone } });
		expect(api.calls).toHaveLength(0);
	});
	it('a link says who has to confirm, and until when', async () => {
		const api = fakeApi({ [`POST /sso/requests/${X}/link`]: () => json({ user: { id: USER_ID, username: 'bia' }, link: { expires_at: '2026-12-29T10:00:00Z' } }) });
		expect(await run(actions.link, { request: X, user: 'other', other: USER_ID })).toMatchObject({ ok: true, linked: { username: 'bia', expiresAt: '2026-12-29T10:00:00Z' } });
		expect(api.calls[0].body).toEqual({ user_id: USER_ID });
	});
	it('reads the count again after a decision', async () => {
		let total = 2;
		fakeApi({ 'GET /sso/requests': () => json(page([], total)), [`POST /sso/requests/${X}/block`]: () => ((total = 1), noContent()) });
		const ev = actionEvent({ path: '/' });
		expect((await panelInfo(ev)).requests).toBe(2);
		await outcome(() => (actions.block as Any)({ ...actionEvent({ path: '/', form: { request: X }, session: ev.locals.session }) } as never));
		expect((await panelInfo(ev)).requests).toBe(1);
	});
});

describe('the list', () => {
	const get = async (path: string) => (await outcome(() => (load as Any)(actionEvent({ path }) as never))) as { value?: { page: unknown; state: string }; error?: unknown };
	it('keeps named fields only; the identifier is the ending the API gives', () => {
		const [r] = decodeRequests(page([request({ subject: 'inteiro', token: 'x', icon: 'y' })])).items;
		expect(JSON.stringify(r)).not.toMatch(/inteiro|token/);
		expect(r).toMatchObject({ subject: '…9f3a', provider: { icon: 'microsoft' }, link: null });
		expect(() => decodeRequests(page([request({ state: 'novo' })]))).toThrow();
	});
	it('asks for what the address says', async () => {
		const api = fakeApi({ 'GET /sso/requests': () => json(page([request({ state: 'blocked' })], 0)) });
		expect((await get(`/pedidos?situacao=bloqueados&provedor=${G}&busca=bia`)).value).toMatchObject({ state: 'blocked', page: { items: [{ name: 'Bia Souza' }] } });
		expect(Object.fromEntries(api.calls.find((c) => c.url.pathname.endsWith('/sso/requests'))!.url.searchParams)).toEqual({ state: 'blocked', provider_id: G, q: 'bia', limit: '50' });
	});
	it('a server without requests has no page, no menu entry and no count', async () => {
		fakeApi({});
		expect((await get('/pedidos')).value).toMatchObject({ page: null });
		const ev = actionEvent({ path: '/' });
		expect(await features(ev)).toMatchObject({ requests: false });
		expect((await panelInfo(ev)).requests).toBeNull();
	});
	it('a failure is an error page, never an empty list', async () => {
		fakeApi({ 'GET /sso/requests': () => json({ error: 'internal' }, 500) });
		expect((await get('/pedidos')).error).toBeDefined();
	});
});

describe('rules of a provider', () => {
	const RULE = { id: G, domain: 'velho.example', action: 'create', group_ids: [G] };
	const raw = (over: Record<string, unknown> = {}) => ({ id: X, slug: 'ms', display_name: 'Microsoft', kind: 'oidc', issuer: 'https://idp.example', client_id: 'c', client_secret_set: true, config: { vendor: 'entra' }, enabled: true, icon: 'microsoft', access_requests: true, rules: { unmatched: 'ask', items: [RULE] }, ...over });
	const server = (answer: () => Response = () => json(raw()), over = {}) => fakeApi({ [`GET /providers/${X}`]: () => json(raw(over)), [`PATCH /providers/${X}`]: answer });
	const sent = (api: ReturnType<typeof fakeApi>) => api.calls.find((c) => c.method === 'PATCH')?.body;

	const REFUSED: [string, string?][] = [['rule_domain_invalid', 'domain'], ['rule_domain_duplicate', 'domain'], ['rule_action_invalid'], ['rule_groups_need_create'], ['too_many_rules'], ['rules_need_tenants'], ['unknown_group']];
	for (const [code, about] of REFUSED) {
		it(`422 ${code}`, async () => {
			server(() => json({ error: code, detail: 'rules.items[1].domain' }, 422));
			const r = await run(provider.rule, { domain: 'exemplo.com', action: 'ask' }, X);
			expect(r).toMatchObject({ status: 422, data: { ok: false, message: p.errors[code as keyof typeof p.errors], ...(about ? { field: about } : {}) } });
			expect(JSON.stringify(r)).not.toContain('rules.items');
		});
	}
	it('adds one to those the server has now, in ASCII, with groups only when it creates', async () => {
		let api = server();
		expect(await run(provider.rule, { domain: '@Pão.example', action: 'create', group: G }, X)).toMatchObject({ ok: true });
		const kept = { domain: 'velho.example', action: 'create', group_ids: [G] };
		expect(sent(api)).toEqual({ rules: { unmatched: 'ask', items: [kept, { domain: 'xn--po-sia.example', action: 'create', group_ids: [G] }] } });
		api = server();
		await run(provider.rule, { was: 'velho.example', action: 'block', group: G }, X);
		expect(sent(api)).toEqual({ rules: { unmatched: 'ask', items: [{ domain: 'velho.example', action: 'block', group_ids: [] }] } });
	});
	it('refuses here a domain that is none or is there already, and a rule that is gone', async () => {
		const api = server();
		for (const domain of ['*.exemplo.com', 'exemplo', 'bia@exemplo.com', '10.0.0.1', '']) expect(await run(provider.rule, { domain, action: 'ask' }, X), domain).toMatchObject({ data: { message: p.errors.rule_domain_invalid } });
		expect(await run(provider.rule, { domain: 'VELHO.example', action: 'ask' }, X)).toMatchObject({ data: { message: p.errors.rule_domain_duplicate } });
		expect(await run(provider.rule, { was: 'outro.example', action: 'ask' }, X)).toMatchObject({ data: { message: p.entry.gone } });
		expect(await run(provider.unrule, { domain: 'outro.example' }, X)).toMatchObject({ data: { message: p.entry.gone } });
		expect(await run(provider.others, { value: 'create' }, X)).toMatchObject({ data: { ok: false } });
		expect(sent(api)).toBeUndefined();
	});
	it('takes one out, and changes the others and the requests by themselves', async () => {
		let api = server();
		await run(provider.unrule, { domain: 'velho.example' }, X);
		expect(sent(api)).toEqual({ rules: { unmatched: 'ask', items: [] } });
		api = server();
		await run(provider.others, { value: 'block' }, X);
		expect(sent(api)).toMatchObject({ rules: { unmatched: 'block', items: [{ domain: 'velho.example' }] } });
		api = server();
		await run(provider.records, { value: 'off' }, X);
		expect(sent(api)).toEqual({ access_requests: false });
	});
	it('an older server has neither rules nor requests, and its mark comes from the kind', async () => {
		const old = decodeProvider(raw({ icon: undefined, access_requests: undefined, rules: undefined }));
		expect([old.rules, old.accessRequests, old.icon]).toEqual([null, null, 'microsoft']);
		expect(decodeProvider(raw({ icon: undefined, kind: 'github', config: {} })).icon).toBe('github');
		expect(decodeProvider(raw({ icon: 'https://x.example/a.png' })).icon).toBe('generic');
		const api = server(undefined, { rules: undefined });
		expect(await run(provider.rule, { domain: 'exemplo.com', action: 'ask' }, X)).toMatchObject({ data: { ok: false } });
		expect(sent(api)).toBeUndefined();
	});
	it('rules it cannot read are an error, never an empty list that the next save would write', async () => {
		for (const rules of [{ unmatched: 'ask' }, { unmatched: 'ask', items: null }, { unmatched: 'ask', items: [{ ...RULE, action: 'novo' }] }]) {
			expect(() => decodeProvider(raw({ rules }))).toThrow();
			const api = server(undefined, { rules });
			expect(await run(provider.rule, { domain: 'exemplo.com', action: 'ask' }, X)).toMatchObject({ data: { ok: false } });
			expect(sent(api)).toBeUndefined();
		}
	});
	it('a domain is compared as the server compares it', () => {
		expect([asciiDomain(' @Exemplo.COM '), asciiDomain('exemplo.com/x'), asciiDomain('localhost')]).toEqual(['exemplo.com', null, null]);
	});
});
