// Identity providers through the BFF (SPEC-ENTERPRISE §9.1, §9.6, §10.4, §15.2) against a fake admin API: the presets,
// the config PATCH that replaces the whole object, the secret that never comes back, the step-up on every write, the
// connection test and the group mappings.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pt } from '#lib/i18n/index.ts';
import { decodeProvider, decodeTest, freeSlug, hiddenRestrictions, parseProvider, presetOf, publicMail } from '#lib/providers.ts';
import { actions as listActions, load as listLoad } from '../routes/(painel)/provedores/+page.server.ts';
import { actions as newActions, load as newLoad } from '../routes/(painel)/provedores/novo/+page.server.ts';
import { actions, load } from '../routes/(painel)/provedores/[id]/+page.server.ts';
import { fakeApi, json, noContent } from './fake-api.ts';
import { actionEvent, outcome } from './event.ts';

type Any = (e: never) => unknown;
const run = (fn: unknown, ev: unknown) => outcome(() => (fn as Any)(ev as never));

const ID = '55555555-6666-4777-8888-999999999999';
const TENANT = '0f0e0d0c-0b0a-4908-8706-050403020100';
const GROUP = '66666666-6666-4777-8888-999999999999';
const MAP = '77777777-6666-4777-8888-999999999999';
const SECRET = 'S3cr3t~value.do-not-leak';
const PASSWORD = 'senha-longa-1';
const t = pt.providers;

const provider = (over: Record<string, unknown> = {}) => ({
	id: ID,
	slug: 'microsoft',
	display_name: 'Microsoft',
	kind: 'oidc',
	issuer: `https://login.microsoftonline.com/${TENANT}/v2.0`,
	client_id: 'app-1',
	client_secret_set: true,
	scopes: [],
	config: { vendor: 'entra', allowed_tenants: [TENANT] },
	enabled: false,
	status: 'disabled',
	callback_url: `https://api.example.com/api/auth/sso/${ID}/callback`,
	created_at: '2026-12-21T10:00:00Z',
	updated_at: '2026-12-21T10:00:00Z',
	only_sign_in_accounts: 0,
	...over
});
const microsoft = { preset: 'microsoft', name: 'Microsoft', tenant: TENANT, client_id: 'app-1', client_secret: SECRET };
const at = (form: Record<string, string>) => actionEvent({ path: `/provedores/${ID}`, params: { id: ID }, form });
const getter = (form: Record<string, string>) => (n: string) => form[n] ?? '';
const writes = (calls: { method: string; url: URL }[]) => calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url.pathname.replace('/admin/v1', '')}`);

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('providers: presets', () => {
	it('Microsoft: one directory becomes the issuer and the only allowed tenant, saved off', () => {
		const r = parseProvider(getter({ ...microsoft, tenant: TENANT.toUpperCase(), slug: 'microsoft', jit: 'on', role: 'guest' }), 'microsoft', null);
		expect(r).toEqual({
			ok: true,
			name: 'Microsoft',
			body: {
				slug: 'microsoft',
				display_name: 'Microsoft',
				kind: 'oidc',
				issuer: `https://login.microsoftonline.com/${TENANT}/v2.0`,
				client_id: 'app-1',
				client_secret: SECRET,
				enabled: false,
				config: { vendor: 'entra', allowed_tenants: [TENANT], jit: true, default_org_role: 'guest' }
			}
		});
	});
	it('Microsoft: several directories and domain names are not offered', () => {
		for (const tenant of ['', 'common', 'organizations', '{tenantid}', 'exemplo.onmicrosoft.com']) {
			expect(parseProvider(getter({ ...microsoft, tenant }), 'microsoft', null)).toEqual({ ok: false, field: 'tenant' });
		}
	});
	it('Microsoft: the directory of personal accounts is refused, as a directory and inside an issuer', async () => {
		const personal = '9188040D-6c67-4c5b-b112-36a304b66dad';
		expect(parseProvider(getter({ ...microsoft, tenant: personal }), 'microsoft', null)).toEqual({ ok: false, field: 'tenant_personal' });
		expect(parseProvider(getter({ ...microsoft, issuer: `https://login.microsoftonline.com/${personal}/v2.0` }), 'oidc', null)).toEqual({ ok: false, field: 'issuer_personal' });
		const api = fakeApi({});
		const r = await run(newActions.default, actionEvent({ path: '/provedores/novo', form: { ...microsoft, tenant: personal } }));
		expect(r.value).toMatchObject({ data: { field: 'tenant', message: t.fields.tenant_personal } });
		expect(writes(api.calls)).toEqual([]);
	});
	it('pointing a provider at another kind of issuer drops its vendor; its restrictions stay until they are removed on purpose', () => {
		const stored = { vendor: 'entra', allowed_tenants: [TENANT], jit: true, stable_subject: 'entra_oid' };
		const form = { name: 'X', client_id: 'c', issuer: 'https://sso.exemplo.com/realms/a', jit: 'on' };
		const config = (f: Record<string, string>) => {
			const r = parseProvider(getter({ ...form, ...f }), 'oidc', stored);
			return r.ok ? r.body.config : r;
		};
		expect(config({})).toEqual({ vendor: 'generic', allowed_tenants: [TENANT], jit: true });
		expect(config({ drop_restrictions: 'on' })).toEqual({ vendor: 'generic', jit: true });
		expect(config({ issuer: 'https://login.microsoftonline.us/x/v2.0' })).toMatchObject({ vendor: 'entra', stable_subject: 'entra_oid' });
	});
	it('saving without touching the issuer never changes the vendor', () => {
		const issuer = 'https://login.example-cloud.com/x/v2.0';
		const r = parseProvider(getter({ name: 'X', client_id: 'c', issuer }), 'oidc', { vendor: 'entra', allowed_tenants: [TENANT], stable_subject: 'entra_oid' }, issuer);
		expect(r.ok && r.body.config).toMatchObject({ vendor: 'entra', stable_subject: 'entra_oid' });
	});
	it('knows the public e-mail domains, and only whole names', () => {
		expect(publicMail('GMAIL.com, @hotmail.com; outlook.com yahoo.com.br icloud.com')).toHaveLength(5);
		expect(publicMail('exemplo.com, notgmail.com, gmail.com.exemplo.org')).toEqual([]);
	});
	it('each form shows the restriction it has a field for and lists the others', () => {
		const p = (config: Record<string, unknown>, over = {}) => hiddenRestrictions(decodeProvider(provider({ config, ...over }))).map((h) => h.key);
		expect(p({ vendor: 'entra', allowed_tenants: [TENANT] })).toEqual([]);
		expect(p({ vendor: 'entra', allowed_tenants: [TENANT], hosted_domain: 'a.example', allowed_orgs: ['o'] })).toEqual(['hosted_domain', 'allowed_orgs']);
		expect(p({ vendor: 'google', hosted_domain: 'a.example', allowed_tenants: [TENANT] }, { issuer: 'https://accounts.google.com' })).toEqual(['allowed_tenants']);
	});
	it('Google, GitHub, Keycloak, Authentik and OIDC send what each needs', () => {
		const base = { name: 'X', client_id: 'c', client_secret: 's' };
		const body = (preset: Parameters<typeof parseProvider>[1], form: Record<string, string>) => {
			const r = parseProvider(getter({ ...base, ...form }), preset, null);
			return r.ok ? r.body : r;
		};
		expect(body('google', { hosted_domain: 'Exemplo.com' })).toMatchObject({ issuer: 'https://accounts.google.com', config: { vendor: 'google', hosted_domain: 'exemplo.com' } });
		const gh = body('github', { orgs: 'acme, other-org' });
		expect(gh).toMatchObject({ kind: 'github', config: { allowed_orgs: ['acme', 'other-org'] } });
		expect(gh).not.toHaveProperty('issuer');
		expect(body('keycloak', { issuer: 'https://sso.exemplo.com/realms/a', domains: '@exemplo.com; b.org' })).toMatchObject({
			issuer: 'https://sso.exemplo.com/realms/a', config: { vendor: 'keycloak', allowed_email_domains: ['exemplo.com', 'b.org'] }
		});
		// The trailing slash is part of an Authentik issuer.
		expect(body('authentik', { issuer: 'https://sso.exemplo.com/application/o/lumi/' })).toMatchObject({ issuer: 'https://sso.exemplo.com/application/o/lumi/' });
		expect(body('oidc', { issuer: 'https://id.exemplo.com', discovery_url: 'https://id.exemplo.com/x', scopes: 'openid groups' })).toMatchObject({
			discovery_url: 'https://id.exemplo.com/x', scopes: ['groups'], config: { vendor: 'generic' }
		});
	});
	it('refuses a bad field by name before the API is asked', () => {
		const base = { name: 'X', client_id: 'c', client_secret: 's', issuer: 'https://a.example' };
		const bad = (form: Record<string, string>) => {
			const r = parseProvider(getter({ ...base, ...form }), 'oidc', null);
			return r.ok ? null : r.field;
		};
		expect(bad({ name: ' ' })).toBe('name');
		expect(bad({ issuer: 'http://a.example' })).toBe('issuer');
		expect(bad({ issuer: 'https://a.example/?x=1' })).toBe('issuer');
		expect(bad({ discovery_url: 'ftp://a' })).toBe('discovery_url');
		expect(bad({ client_secret: '' })).toBe('client_secret');
		expect(bad({ client_secret: 'x'.repeat(4097) })).toBe('client_secret');
		expect(bad({ domains: 'sem ponto' })).toBe('domains');
		expect(bad({ email_linking: 'on' })).toBe('link_domains');
		expect(bad({ slug: 'Não' })).toBe('slug');
		expect(bad({ scopes: 'a"b' })).toBe('scopes');
	});
	it('never offers jit_unrestricted, and opens odd issuers in the plain form', () => {
		const r = parseProvider(getter({ ...microsoft, jit_unrestricted: 'on' }), 'microsoft', null);
		expect(JSON.stringify(r)).not.toContain('jit_unrestricted');
		expect(presetOf('oidc', 'entra', 'https://login.microsoftonline.com/{tenantid}/v2.0')).toBe('oidc');
		expect(presetOf('oidc', 'entra', 'https://login.microsoftonline.us/x/v2.0')).toBe('oidc');
		expect(presetOf('oidc', 'entra', `https://login.microsoftonline.com/${TENANT}/v2.0`)).toBe('microsoft');
		expect(freeSlug('google', ['google', 'google-2'])).toBe('google-3');
	});
});

describe('providers: create', () => {
	it('steps up, saves off and goes to step 2; the secret is only in that one request', async () => {
		let stepped = false;
		const logs = (['log', 'warn', 'error', 'info', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
		const routes = {
			'POST /step-up': () => ((stepped = true), json({ expires_at: 'x' })),
			'POST /providers': () => (stepped ? json(provider(), 201) : json({ error: 'step_up_required' }, 428))
		};
		fakeApi(routes);
		const first = await run(newActions.default, actionEvent({ path: '/provedores/novo', form: microsoft }));
		expect(first.value).toMatchObject({ status: 428, data: { stepUp: true } });
		expect(JSON.stringify(first.value)).not.toContain(SECRET);

		const api = fakeApi(routes);
		const again = await run(newActions.default, actionEvent({ path: '/provedores/novo', form: { ...microsoft, stepup_password: PASSWORD } }));
		expect(again.redirect).toEqual({ status: 303, location: `/provedores/${ID}` });
		expect(writes(api.calls)).toEqual(['POST /step-up', 'POST /providers']);
		expect(api.calls[1].body).toMatchObject({ enabled: false, client_secret: SECRET });
		for (const c of api.calls) expect(c.url.href).not.toContain(SECRET);
		for (const log of logs) expect(log).not.toHaveBeenCalled();
	});

	it('says every refusal in words, and never repeats what the server said about the secret', async () => {
		const cases: [number, string, string][] = [
			[409, 'secret_key_missing', t.errors.secret_key_missing],
			[409, 'slug_taken', t.errors.slug_taken],
			[409, 'last_provider', t.errors.last_provider],
			[409, 'mapping_exists', t.errors.mapping_exists],
			[422, 'jit_needs_restriction', t.errors.jit_needs_restriction],
			[422, 'tenant_not_allowed', t.errors.tenant_not_allowed],
			[422, 'not_supported', t.errors.not_supported],
			[422, 'invalid', t.errors.invalid],
			[400, 'validation_failed', t.errors.invalid]
		];
		for (const [status, error, message] of cases) {
			fakeApi({ 'POST /providers': () => json({ error, detail: `bad value ${SECRET}` }, status) });
			const r = await run(newActions.default, actionEvent({ path: '/provedores/novo', form: microsoft }));
			expect(r.value, error).toMatchObject({ status, data: { ok: false, message } });
			expect(JSON.stringify(r.value), error).not.toContain(SECRET);
		}
		expect(t.errors.secret_key_missing).toContain('LUMI_SECRET_KEY');
	});

	it('names the field the server refused, and an lpa_ token is told to sign in', async () => {
		fakeApi({ 'POST /providers': () => json({ error: 'invalid', detail: 'issuer must be https' }, 422) });
		const r = await run(newActions.default, actionEvent({ path: '/provedores/novo', form: microsoft }));
		expect(r.value).toMatchObject({ status: 422, data: { field: 'issuer', message: t.fields.issuer } });
		fakeApi({ 'POST /providers': () => json({ error: 'session_required' }, 403) });
		const s = await run(newActions.default, actionEvent({ path: '/provedores/novo', form: microsoft }));
		expect(s.value).toMatchObject({ status: 403, data: { sessionRequired: true, message: pt.errors.sessionRequired } });
	});

	it('the form suggests a free identifier; an unknown kind is the list of kinds', async () => {
		fakeApi({ 'GET /providers': () => json({ items: [provider()] }) });
		const ev = (q: string) => ({ ...actionEvent({ path: '/provedores/novo' }), url: new URL(`https://x.example/provedores/novo${q}`) });
		expect((await run(newLoad, ev('?tipo=microsoft'))).value).toEqual({ preset: 'microsoft', slug: 'microsoft-2', hasOrg: false });
		expect((await run(newLoad, ev('?tipo=saml'))).value).toMatchObject({ preset: null });
	});
});

describe('providers: page and edit', () => {
	it('no page data carries a secret, even from a server that sends one', async () => {
		const leaky = provider({ client_secret: SECRET, client_secret_enc: SECRET, config: { vendor: 'entra', note: SECRET } });
		fakeApi({ 'GET /providers': () => json({ items: [leaky] }), [`GET /providers/${ID}`]: () => json(leaky) });
		const list = await run(listLoad, actionEvent({ path: '/provedores' }));
		const one = await run(load, at({}));
		expect(list.value).toMatchObject({ available: true, providers: [{ id: ID, preset: 'microsoft', secretSet: true }] });
		expect(one.value).toMatchObject({ provider: { tenant: TENANT, secretSet: true, callbackUrl: expect.stringContaining(ID) } });
		expect(JSON.stringify([list.value, one.value])).not.toContain(SECRET);
	});

	it('keeps every config key the form does not show; a blank secret is not sent', async () => {
		const config = { vendor: 'entra', allowed_tenants: [TENANT], jit: true, exchange_audiences: ['api://lumi'], stable_subject: 'entra_oid', future_key: { a: 1 }, default_org_role: 'guest', trust_idp_mfa: true };
		const api = fakeApi({ [`GET /providers/${ID}`]: () => json(provider({ config })), [`PATCH /providers/${ID}`]: () => json(provider()) });
		const r = await run(actions.save, at({ name: 'Contas da casa', tenant: TENANT, client_id: 'app-2', client_secret: '', jit: 'on' }));
		expect(r.value).toMatchObject({ ok: true });
		const body = api.calls.at(-1)!.body as Record<string, unknown>;
		expect(body).toEqual({
			display_name: 'Contas da casa',
			issuer: `https://login.microsoftonline.com/${TENANT}/v2.0`,
			client_id: 'app-2',
			scopes: [],
			config: { vendor: 'entra', allowed_tenants: [TENANT], jit: true, exchange_audiences: ['api://lumi'], stable_subject: 'entra_oid', future_key: { a: 1 }, default_org_role: 'guest' }
		});
	});

	it('a new secret goes to the API and nowhere else', async () => {
		const api = fakeApi({ [`GET /providers/${ID}`]: () => json(provider()), [`PATCH /providers/${ID}`]: () => json(provider({ client_secret: SECRET })) });
		const r = await run(actions.save, at({ name: 'M', tenant: TENANT, client_id: 'a', client_secret: SECRET }));
		expect((api.calls.at(-1)!.body as Record<string, unknown>).client_secret).toBe(SECRET);
		expect(JSON.stringify(r.value)).not.toContain(SECRET);
	});

	it('turning on and off sends the chosen state, and the last way in is explained', async () => {
		const routes = { [`GET /providers/${ID}`]: () => json(provider({ enabled: true })), [`PATCH /providers/${ID}`]: () => noContent() };
		const api = fakeApi(routes);
		await run(listActions.toggle, actionEvent({ path: '/provedores', form: { provider: ID, enabled: 'true' } }));
		expect(api.calls.at(-1)!.body).toEqual({ enabled: true });
		fakeApi({ ...routes, [`PATCH /providers/${ID}`]: () => json({ error: 'last_provider' }, 409) });
		const r = await run(actions.toggle, at({ enabled: 'false' }));
		expect(r.value).toMatchObject({ status: 409, data: { message: t.errors.last_provider } });
	});

	it('delete needs the typed identifier, then leaves the page', async () => {
		const api = fakeApi({ [`GET /providers/${ID}`]: () => json(provider()), [`DELETE /providers/${ID}`]: () => noContent() });
		expect((await run(actions.delete, at({ confirm: 'outro' }))).value).toMatchObject({ status: 400 });
		expect(writes(api.calls)).toEqual([]);
		expect((await run(actions.delete, at({ confirm: 'microsoft' }))).redirect).toEqual({ status: 303, location: '/provedores' });
	});
});

describe('providers: connection test', () => {
	it('shows only where the server has the route: 405 on GET is yes, 404 is no', async () => {
		const base = { [`GET /providers/${ID}`]: () => json(provider()) };
		fakeApi(base);
		expect((await run(load, at({}))).value).toMatchObject({ canTest: false });
		const api = fakeApi({ ...base, [`GET /providers/${ID}/test`]: () => json({ error: 'method_not_allowed' }, 405) });
		expect((await run(load, at({}))).value).toMatchObject({ canTest: true });
		// Looking never runs the test.
		expect(writes(api.calls)).toEqual([]);
	});
	it('too many tests: says when to try again', async () => {
		fakeApi({ [`POST /providers/${ID}/test`]: () => new Response(JSON.stringify({ error: 'rate_limited' }), { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '6' } }) });
		const r = (await run(actions.test, at({}))).value as { status: number; data: { message: string } };
		expect(r.status).toBe(429);
		expect(r.data.message).toContain('6 s');
	});
	it('is never a pass with nothing checked or with a failure listed', () => {
		expect(decodeTest({ ok: true, checks: [] }).ok).toBe(false);
		expect(decodeTest({ ok: true, checks: [{ id: 'jwks', ok: false, code: 'no_keys' }] }).ok).toBe(false);
	});
	it('returns the checks, without step-up, and drops anything that is not a short code', async () => {
		fakeApi({ [`POST /providers/${ID}/test`]: () => json({ ok: false, checks: [{ id: 'discovery', ok: true, code: null }, { id: 'issuer', ok: false, code: 'issuer_mismatch' }] }) });
		const r = await run(actions.test, at({}));
		expect(r.value).toEqual({ ok: true, message: t.setup.testBad, test: { ok: false, checks: [{ id: 'discovery', ok: true, code: null }, { id: 'issuer', ok: false, code: 'issuer_mismatch' }] } });
		expect(decodeTest({ ok: false, checks: [{ id: 'jwks', ok: false, code: 'body: <html>' }] }).checks[0].code).toBeNull();
		fakeApi({});
		expect((await run(actions.test, at({}))).value).toMatchObject({ status: 404, data: { message: t.setup.noTest } });
	});
});

describe('providers: group mapping', () => {
	const org = { id: GROUP, name: 'Casa', slug: 'casa', default_role: 'member', audit_retention_days: 365, created_at: 'x' };
	const group = { id: GROUP, slug: 'eng', name: 'Engenharia', parent_id: null, depth: 1, members: 2, created_at: 'x' };
	it('lists only with an organization', async () => {
		const base = { [`GET /providers/${ID}`]: () => json(provider()), [`GET /providers/${ID}/mappings`]: () => json({ items: [{ id: MAP, claim: 'groups', value: 'v', group_id: GROUP, created_at: 'x' }] }), 'GET /groups': () => json({ items: [group] }) };
		fakeApi(base);
		expect((await run(load, at({}))).value).toMatchObject({ mapping: null, hasOrg: false });
		fakeApi({ ...base, 'GET /org': () => json(org) });
		expect((await run(load, at({}))).value).toMatchObject({ mapping: { rows: [{ id: MAP, value: 'v', groupId: GROUP }], groups: [{ name: 'Engenharia' }] } });
	});
	it('adds with PUT, keeps the case of the value, and removes by id', async () => {
		const api = fakeApi({ [`PUT /providers/${ID}/mappings`]: () => json({ id: MAP }, 201), [`DELETE /providers/${ID}/mappings/${MAP}`]: () => noContent() });
		expect((await run(actions.map, at({ value: ' /Eng/Back ', group: GROUP }))).value).toMatchObject({ ok: true });
		expect(api.calls[0].body).toEqual({ value: '/Eng/Back', group_id: GROUP });
		expect((await run(actions.unmap, at({ mapping: MAP }))).value).toMatchObject({ ok: true });
		expect((await run(actions.map, at({ value: '', group: GROUP }))).value).toMatchObject({ status: 400, data: { field: 'value' } });
		expect((await run(actions.map, at({ value: 'x', group: '' }))).value).toMatchObject({ status: 400, data: { field: 'group' } });
	});
});

it('decodes a provider with no config', () => {
	expect(decodeProvider(provider({ config: null }))).toMatchObject({ jit: false, role: 'member', preset: 'oidc' });
});
