// Enterprise pages (SPEC-ENTERPRISE §15, wave E3): decoders, error mapping, the step-up flow through the BFF, the
// session_required refusal, the access matrix and its CSV, personal books as metadata only, the panel login's second
// factor, and the feature checks for the E2/E4 routes. All against a fake admin API.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminErrorFor, adminErrorMessage } from '#lib/admin.ts';
import {
	csvCell,
	decodeGrant,
	decodeMatrixRow,
	decodePolicies,
	decodeProviders,
	decodeTree,
	matrixCsv,
	ownerList,
	parentChoices,
	type GroupNode
} from '#lib/enterprise.ts';
import { pt } from '#lib/i18n/index.ts';
import { loginThrottle, mfaChallenges, sessions } from '#lib/server/sessions.ts';
import { actions as orgActions, load as orgLoad } from '../routes/(painel)/organizacao/+page.server.ts';
import { actions as groupActions } from '../routes/(painel)/grupos/[id]/+page.server.ts';
import { load as accessLoad } from '../routes/(painel)/acesso/+page.server.ts';
import { GET as accessExport } from '../routes/(painel)/acesso/exportar/+server.ts';
import { actions as vaultActions, load as vaultLoad } from '../routes/(painel)/cofres/[id]/+page.server.ts';
import { load as providersLoad } from '../routes/(painel)/provedores/+page.server.ts';
import { load as policiesLoad } from '../routes/(painel)/politicas/+page.server.ts';
import { actions as loginActions } from '../routes/entrar/+page.server.ts';
import { TOKEN_ID, USER_ID, VAULT_ID, fakeApi, json, noContent, user, vault } from './fake-api.ts';
import { actionEvent, outcome } from './event.ts';

type Any = (e: never) => unknown;
const run = (fn: unknown, ev: unknown) => outcome(() => (fn as Any)(ev as never));

const GROUP = '22222222-3333-4444-8555-666666666666';
const CHILD = '33333333-4444-4555-8666-777777777777';
const ROLE = '44444444-5555-4666-8777-888888888888';
const ORG = { id: '55555555-6666-4777-8888-999999999999', name: 'Acme', slug: 'acme', default_role: 'member', audit_retention_days: 365, created_at: '2026-12-14T10:00:00Z' };

/** A panel session of a person (lps_): the routes that can bring the actor access need one (§15.1). */
function person() {
	return sessions.create('lps_' + 'B'.repeat(43), {
		id: TOKEN_ID,
		name: 'ana',
		expiresAt: Number.MAX_SAFE_INTEGER,
		kind: 'session',
		userId: USER_ID,
		username: 'ana'
	});
}

afterEach(() => {
	vi.unstubAllGlobals();
	loginThrottle.succeed('100.64.0.7');
	loginThrottle.succeed('user:ana');
});

describe('decoders', () => {
	it('reads the tree, the matrix (both key spellings), grants and lenient E2/E4 shapes', () => {
		const tree = decodeTree({
			roots: [{ id: GROUP, slug: 'eng', name: 'Eng', depth: 1, members: 2, children: [{ id: CHILD, slug: 'web', name: 'Web', depth: 2, members: 1, children: [] }] }]
		});
		expect(tree[0].children[0].slug).toBe('web');
		expect(decodeMatrixRow({ user: USER_ID, vault: VAULT_ID, level: 'edit', via: ['group:eng'], ceilings: null })).toEqual({
			user: USER_ID, vault: VAULT_ID, level: 'edit', via: ['group:eng'], ceilings: []
		});
		expect(decodeMatrixRow({ user_id: USER_ID, vault_id: VAULT_ID, level: 'read', via: [], ceilings: [] }).user).toBe(USER_ID);
		expect(() => decodeMatrixRow({ user: USER_ID, vault: VAULT_ID, level: 'owner' })).toThrow();
		const g = decodeGrant({ id: ROLE, subject_kind: 'group', subject_id: GROUP, role_id: ROLE, role: 'Editor', no_inherit: false, created_at: 'x', group: { slug: 'eng', name: 'Eng' } });
		expect(g.group?.slug).toBe('eng');
		expect(decodeProviders({ items: [{ id: GROUP, slug: 'entra', display_name: 'Entra', kind: 'oidc', enabled: true, client_secret_set: true, client_secret: 'never-shown' }] })[0]).toEqual({
			id: GROUP, slug: 'entra', name: 'Entra', kind: 'oidc', issuer: '', enabled: true, secretSet: true
		});
		expect(decodePolicies({ items: [{ key: 'mfa', value: 'optional' }, { key: 'secret', value: 'x' }] })).toEqual({ mfa: 'optional' });
		expect(decodePolicies({ password_login: 'enabled', mfa: { nested: true } })).toEqual({ password_login: 'enabled' });
	});

	it('never offers a group, its descendants or a too-deep parent when re-parenting (§4.2)', () => {
		const n = (id: string, children: GroupNode[] = []): GroupNode => ({ id, slug: id, name: id, depth: 1, members: 0, children });
		const tree = [n('a', [n('b', [n('c', [n('d')])])]), n('x')];
		const ids = parentChoices(tree, 'b').map((g) => g.id);
		expect(ids).not.toContain('b');
		expect(ids).not.toContain('c');
		expect(ids).not.toContain('d');
		// b's subtree is 3 high: under x (level 1) it reaches level 4, under a (level 1) too.
		expect(ids).toEqual(['a', 'x']);
		const deep = [n('1', [n('2', [n('3', [n('4', [n('5')])])])]), n('z')];
		expect(parentChoices(deep, 'z').map((g) => g.id)).toEqual(['1', '2', '3', '4']);
	});

	it('guards CSV cells and splits owners', () => {
		expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
		expect(csvCell('a,b')).toBe('"a,b"');
		expect(csvCell('  =1+1')).toBe("'  =1+1");
		expect(csvCell(' \t@cmd')).toBe("' \t@cmd");
		expect(csvCell('plain')).toBe('plain');
		expect(ownerList(' ana, bia;ana  carl ')).toEqual(['ana', 'bia', 'carl']);
	});
});

describe('error mapping', () => {
	it('keeps the panel signed in on coded 403s and maps 428/422', () => {
		expect(adminErrorFor(403, { error: 'session_required' }, null).kind).toBe('sessionRequired');
		expect(adminErrorFor(403, { error: 'forbidden' }, null).kind).toBe('forbidden');
		expect(adminErrorFor(403, null, null).kind).toBe('unauthorized');
		expect(adminErrorFor(428, { error: 'step_up_required' }, null).kind).toBe('stepUp');
		expect(adminErrorFor(422, { error: 'org_required' }, null).kind).toBe('orgRequired');
		expect(adminErrorMessage(adminErrorFor(409, { error: 'group_cycle' }, null))).toBe(pt.errors.codes.group_cycle);
		const mfa = adminErrorFor(401, { error: 'mfa_required', mfa_token: 'lmf_x', methods: ['totp'] }, null);
		expect(mfa.details).toMatchObject({ code: 'mfa_required', mfaToken: 'lmf_x', methods: ['totp'] });
	});
});

describe('organization', () => {
	it('shows the create form when the server has none (404), with no member read', async () => {
		const api = fakeApi({ 'GET /org': () => json({ error: 'not_found' }, 404) });
		const r = await run(orgLoad, actionEvent({ path: '/organizacao' }));
		expect(r.value).toMatchObject({ org: null, members: [] });
		expect(api.calls).toHaveLength(1);
	});

	it('checks the slug and retention before calling the API', async () => {
		const api = fakeApi({});
		const r = await run(orgActions.create, actionEvent({ path: '/organizacao', form: { name: 'Acme', slug: 'Acme!', retention: '365', owners: 'ana' } }));
		expect(r.value).toMatchObject({ status: 400 });
		const r2 = await run(orgActions.create, actionEvent({ path: '/organizacao', form: { name: 'Acme', slug: 'acme', retention: '10', owners: 'ana' } }));
		expect(r2.value).toMatchObject({ status: 400 });
		expect(api.calls).toHaveLength(0);
	});

	it('creates it with the owners and the explicit retention', async () => {
		const api = fakeApi({ 'POST /org': () => json(ORG, 201) });
		const r = await run(orgActions.create, actionEvent({ path: '/organizacao', form: { name: 'Acme', slug: 'acme', retention: '400', owners: 'ana, bia', default_role: 'guest' } }));
		expect(r.value).toMatchObject({ ok: true });
		expect(api.calls[0].body).toEqual({ name: 'Acme', slug: 'acme', default_role: 'guest', audit_retention_days: 400, owners: ['ana', 'bia'] });
	});
});

describe('step-up (SPEC-ENTERPRISE §13.4)', () => {
	const form = { user: USER_ID, role: 'admin', username: 'ana' };

	it('a 428 asks the page for the password and keeps the session', async () => {
		const session = person();
		fakeApi({ [`PATCH /org/members/${USER_ID}`]: () => json({ error: 'step_up_required' }, 428) });
		const ev = actionEvent({ path: '/organizacao', form, session });
		const r = await run(orgActions.role, ev);
		expect(r.value).toMatchObject({ status: 428, data: { stepUp: true, message: pt.errors.stepUp } });
		expect(sessions.get(session.id)).not.toBeNull();
		expect(ev.cookies.deleted).toEqual([]);
	});

	it('with the password: POST /step-up, then the change again, never echoing the password', async () => {
		const session = person();
		let stepped = false;
		const api = fakeApi({
			'POST /step-up': () => {
				stepped = true;
				return json({ expires_at: '2026-12-14T10:05:00Z' });
			},
			[`PATCH /org/members/${USER_ID}`]: () => (stepped ? noContent() : json({ error: 'step_up_required' }, 428))
		});
		const r = await run(orgActions.role, actionEvent({ path: '/organizacao', form: { ...form, stepup_password: 'hunter2hunter2' }, session }));
		expect(r.value).toMatchObject({ ok: true });
		expect(api.calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual(['POST /admin/v1/step-up', `PATCH /admin/v1/org/members/${USER_ID}`]);
		expect(api.calls[0].body).toEqual({ password: 'hunter2hunter2' });
		expect(JSON.stringify(r.value)).not.toContain('hunter2');
	});

	it('a wrong password keeps the dialog open and the panel signed in', async () => {
		const session = person();
		const api = fakeApi({ 'POST /step-up': () => json({ error: 'invalid_credentials' }, 401) });
		const ev = actionEvent({ path: '/organizacao', form: { ...form, stepup_password: 'nope-nope-nope' }, session });
		const r = await run(orgActions.role, ev);
		expect(r.value).toMatchObject({ status: 401, data: { stepUp: true, message: pt.errors.stepUpFailed } });
		expect(api.calls).toHaveLength(1);
		expect(sessions.get(session.id)).not.toBeNull();
		expect(r.redirect).toBeUndefined();
	});

	it('a dead credential during step-up signs out like any other 401', async () => {
		const session = person();
		fakeApi({ 'POST /step-up': () => json({ error: 'unauthorized' }, 401) });
		const r = await run(orgActions.role, actionEvent({ path: '/organizacao', form: { ...form, stepup_password: 'pw-pw-pw-pw' }, session }));
		expect(r.redirect).toEqual({ status: 303, location: '/entrar?motivo=token' });
		expect(sessions.get(session.id)).toBeNull();
	});

	it('asks for the second factor on mfa_required and sends it as totp or recovery', async () => {
		const session = person();
		fakeApi({ 'POST /step-up': () => json({ error: 'mfa_required' }, 401) });
		const r = await run(orgActions.role, actionEvent({ path: '/organizacao', form: { ...form, stepup_password: 'pw-pw-pw-pw' }, session }));
		expect(r.value).toMatchObject({ status: 401, data: { stepUp: true, stepUpCode: true } });
		const api = fakeApi({ 'POST /step-up': () => json({ expires_at: 'x' }), [`PATCH /org/members/${USER_ID}`]: () => noContent() });
		await run(orgActions.role, actionEvent({ path: '/organizacao', form: { ...form, stepup_password: 'pw-pw-pw-pw', stepup_code: '123 456' }, session }));
		expect(api.calls[0].body).toEqual({ password: 'pw-pw-pw-pw', method: 'totp', code: '123456' });
		await run(orgActions.role, actionEvent({ path: '/organizacao', form: { ...form, stepup_password: 'pw-pw-pw-pw', stepup_code: 'abcde-12345' }, session }));
		expect(api.calls[2].body).toEqual({ password: 'pw-pw-pw-pw', method: 'recovery', code: 'abcde12345' });
	});
});

describe('no step-up loop', () => {
	it('act answers a 428 with a plain message and no password field', async () => {
		fakeApi({ [`PATCH /groups/${GROUP}`]: () => json({ error: 'step_up_required' }, 428) });
		const r = await run(groupActions.update, actionEvent({ path: `/grupos/${GROUP}`, params: { id: GROUP }, form: { name: 'Eng' } }));
		expect(r.value).toMatchObject({ status: 428, data: { message: pt.errors.stepUp } });
		expect((r.value as { data: Record<string, unknown> }).data.stepUp).toBeUndefined();
	});

	it('book delete steps up and retries instead of looping', async () => {
		const session = person();
		let stepped = false;
		const api = fakeApi({
			[`GET /vaults/${VAULT_ID}`]: () => json(vault()),
			'POST /step-up': () => {
				stepped = true;
				return json({ expires_at: 'x' });
			},
			[`DELETE /vaults/${VAULT_ID}`]: () => (stepped ? noContent() : json({ error: 'step_up_required' }, 428))
		});
		const first = await run(vaultActions.delete, actionEvent({ path: `/cofres/${VAULT_ID}`, params: { id: VAULT_ID }, form: { confirm: 'diario' }, session }));
		expect(first.value).toMatchObject({ status: 428, data: { stepUp: true } });
		const second = await run(vaultActions.delete, actionEvent({ path: `/cofres/${VAULT_ID}`, params: { id: VAULT_ID }, form: { confirm: 'diario', stepup_password: 'pw-pw-pw-pw' }, session }));
		expect(second.redirect?.location).toMatch(/^\/cofres\?apagado=diario/);
		expect(api.calls.filter((c) => c.method === 'DELETE')).toHaveLength(2);
	});
});

describe('groups', () => {
	it('an lpa_ token gets a clear session_required message and stays signed in', async () => {
		fakeApi({
			'GET /users': () => json({ items: [user()], more: false, next: null }),
			[`PUT /groups/${GROUP}/members/${USER_ID}`]: () => json({ error: 'session_required', detail: 'x' }, 403)
		});
		const ev = actionEvent({ path: `/grupos/${GROUP}`, params: { id: GROUP }, form: { username: 'ana', role: 'member' } });
		const r = await run(groupActions.member, ev);
		expect(r.value).toMatchObject({ status: 403, data: { sessionRequired: true, message: pt.errors.sessionRequired } });
		expect(r.redirect).toBeUndefined();
		expect(ev.cookies.deleted).toEqual([]);
	});

	it('adds by exact username only', async () => {
		const api = fakeApi({ 'GET /users': () => json({ items: [user({ username: 'anabela' })], more: false, next: null }) });
		const r = await run(groupActions.member, actionEvent({ path: `/grupos/${GROUP}`, params: { id: GROUP }, form: { username: 'ana', role: 'member' }, session: person() }));
		expect(r.value).toMatchObject({ status: 400 });
		expect(api.calls).toHaveLength(1);
	});

	it('refuses a role outside owner, maintainer, member', async () => {
		const api = fakeApi({});
		const r = await run(groupActions.member, actionEvent({ path: `/grupos/${GROUP}`, params: { id: GROUP }, form: { user: USER_ID, role: 'admin' }, session: person() }));
		expect(r.value).toMatchObject({ status: 400 });
		expect(api.calls).toHaveLength(0);
	});
});

describe('access matrix', () => {
	const routes = {
		'GET /org': () => json(ORG),
		'GET /users': () => json({ items: [user()], more: false, next: null }),
		'GET /groups': () => json({ items: [] }),
		'GET /vaults': () => json({ items: [vault({ kind: 'standard', read_only: false })], more: false, next: null }),
		'GET /access/matrix': () =>
			json({ items: [{ user: USER_ID, vault: VAULT_ID, level: 'edit', via: ['direct', 'group:=cmd'], ceilings: [] }] })
	};

	it('asks the API for exactly one filter', async () => {
		const api = fakeApi(routes);
		const r = await run(accessLoad, actionEvent({ path: `/acesso?usuario=${USER_ID}` }));
		expect((r.value as { rows: unknown[] }).rows).toHaveLength(1);
		const m = api.calls.find((c) => c.url.pathname.endsWith('/access/matrix'))!;
		expect(m.url.search).toBe(`?user=${USER_ID}`);
		const api2 = fakeApi(routes);
		await run(accessLoad, actionEvent({ path: `/acesso?usuario=${USER_ID}&cofre=${VAULT_ID}` }));
		expect(api2.calls.some((c) => c.url.pathname.endsWith('/access/matrix'))).toBe(false);
	});

	it('exports CSV with names, levels and reasons, formula-guarded, no-store', async () => {
		fakeApi(routes);
		const ev = { ...actionEvent({ path: `/acesso/exportar?cofre=${VAULT_ID}` }), request: new Request('https://x/acesso/exportar') };
		const res = (await (accessExport as unknown as (e: unknown) => Promise<Response>)(ev)) as Response;
		expect(res.headers.get('Cache-Control')).toBe('no-store');
		const text = await res.text();
		expect(text).toContain(`ana,${USER_ID},diario,${VAULT_ID},edit,direct group:=cmd,`);
		const lines = text.trim().split('\r\n');
		expect(lines).toHaveLength(2);
	});
});

describe('books (§5–§7)', () => {
	const base = (over: Record<string, unknown>) => ({
		[`GET /vaults/${VAULT_ID}`]: () => json(vault(over)),
		'GET /federations': () => json({ items: [], more: false, next: null }),
		[`GET /vaults/${VAULT_ID}/members`]: () => json({ members: [], roles: [{ id: ROLE, name: 'Editor', seed: true, members: 0 }] }),
		'GET /invites': () => json({ items: [], more: false, next: null }),
		'GET /audit': () => json({ entries: [], more: false, next: null }),
		[`GET /vaults/${VAULT_ID}/grants`]: () => json({ items: [] }),
		'GET /groups': () => json({ items: [] })
	});

	it('a personal book reads no grants (metadata only)', async () => {
		const api = fakeApi(base({ kind: 'personal', read_only: false }));
		const r = await run(vaultLoad, actionEvent({ path: `/cofres/${VAULT_ID}`, params: { id: VAULT_ID } }));
		expect((r.value as { enterprise: unknown }).enterprise).toMatchObject({ grants: null });
		expect(api.calls.some((c) => c.url.pathname.endsWith('/grants'))).toBe(false);
	});

	it('without an organization the section is absent', async () => {
		fakeApi(base({}));
		const r = await run(vaultLoad, actionEvent({ path: `/cofres/${VAULT_ID}`, params: { id: VAULT_ID } }));
		expect((r.value as { enterprise: unknown }).enterprise).toBeNull();
	});

	it('a grant goes as the API shape; never to personal from here', async () => {
		const api = fakeApi({ [`PUT /vaults/${VAULT_ID}/grants`]: () => json({ id: ROLE, subject_kind: 'group', subject_id: GROUP, role_id: ROLE, role: 'Editor', no_inherit: true, created_at: 'x' }, 201) });
		const r = await run(vaultActions.grant, actionEvent({ path: `/cofres/${VAULT_ID}`, params: { id: VAULT_ID }, form: { subject_kind: 'group', subject_id: GROUP, role_id: ROLE, no_inherit: 'on' }, session: person() }));
		expect(r.value).toMatchObject({ ok: true });
		expect(api.calls[0].body).toEqual({ subject_kind: 'group', subject_id: GROUP, role_id: ROLE, no_inherit: true });
		const r2 = await run(vaultActions.kind, actionEvent({ path: `/cofres/${VAULT_ID}`, params: { id: VAULT_ID }, form: { kind: 'personal' } }));
		expect(r2.value).toMatchObject({ status: 400 });
		expect(api.calls).toHaveLength(1);
	});
});

describe('E2/E4 routes behind a feature check', () => {
	it('hides providers and policies when the server answers 404', async () => {
		fakeApi({ 'GET /org': () => json({ error: 'not_found' }, 404) });
		expect((await run(providersLoad, actionEvent({ path: '/provedores' }))).value).toMatchObject({ available: false });
		expect((await run(policiesLoad, actionEvent({ path: '/politicas' }))).value).toMatchObject({ available: false });
	});

	it('never shows a provider secret', async () => {
		fakeApi({ 'GET /providers': () => json({ items: [{ id: GROUP, slug: 'gh', kind: 'github', enabled: false, client_secret: 's3cr3t' }] }) });
		const r = await run(providersLoad, actionEvent({ path: '/provedores' }));
		expect(JSON.stringify(r.value)).not.toContain('s3cr3t');
	});
});

describe('panel login with a second factor (§13.3)', () => {
	it('keeps the mfa_token server-side and finishes with the code', async () => {
		fakeApi({ 'POST /session': () => json({ error: 'mfa_required', mfa_token: 'lmf_secret_token', methods: ['totp'] }, 401) });
		const r = await run(loginActions.usuario, actionEvent({ path: '/entrar', form: { username: 'ana', password: 'right-password' }, session: null }));
		const data = (r.value as { data: { mfa: string; message: string } }).data;
		expect(data.message).toBe(pt.login.mfa.prompt);
		expect(JSON.stringify(r.value)).not.toContain('lmf_secret_token');
		expect(mfaChallenges.get(data.mfa)?.mfaToken).toBe('lmf_secret_token');

		const api = fakeApi({
			'POST /session/mfa': () =>
				json({ token: 'lps_' + 'C'.repeat(43), id: TOKEN_ID, name: 'ana', expires_at: '2099-01-01T00:00:00Z', kind: 'session', user: { id: USER_ID, username: 'ana' } }, 201)
		});
		const ev = actionEvent({ path: '/entrar', form: { mfa: data.mfa, code: '123 456' }, session: null });
		const r2 = await run(loginActions.mfa, ev);
		expect(r2.redirect).toEqual({ status: 303, location: '/' });
		expect(api.calls[0].body).toEqual({ mfa_token: 'lmf_secret_token', method: 'totp', code: '123456' });
		expect(ev.cookies.jar.size).toBe(1);
		expect(mfaChallenges.get(data.mfa)).toBeNull();
	});

	it('an unknown challenge goes back to the password', async () => {
		const api = fakeApi({});
		const r = await run(loginActions.mfa, actionEvent({ path: '/entrar', form: { mfa: 'x'.repeat(43), code: '123456' }, session: null }));
		expect(r.value).toMatchObject({ status: 401, data: { message: pt.login.mfa.expired } });
		expect(api.calls).toHaveLength(0);
	});
});
