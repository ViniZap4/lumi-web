// Every panel action that the server may answer with 428 step_up_required (SPEC-ENTERPRISE §15.2, SPEC-ADMIN §2.11):
// the first try asks for the password and echoes nothing typed, the second sends POST /step-up and then the very same
// change; an lpa_ token (403 session_required) gets a sentence and stays signed in.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pt } from '#lib/i18n/index.ts';
import { actions as book } from '../routes/(painel)/cofres/[id]/+page.server.ts';
import { actions as group } from '../routes/(painel)/grupos/[id]/+page.server.ts';
import { actions as org } from '../routes/(painel)/organizacao/+page.server.ts';
import { actions as policies } from '../routes/(painel)/politicas/+page.server.ts';
import { actions as requests } from '../routes/(painel)/pedidos/+page.server.ts';
import { actions as provider } from '../routes/(painel)/provedores/[id]/+page.server.ts';
import { actions as providers } from '../routes/(painel)/provedores/+page.server.ts';
import { actions as newProvider } from '../routes/(painel)/provedores/novo/+page.server.ts';
import { actions as person } from '../routes/(painel)/usuarios/[id]/+page.server.ts';
import { USER_ID, VAULT_ID, fakeApi, json, user, vault } from './fake-api.ts';
import { actionEvent, liveSession, outcome } from './event.ts';

type Any = (e: never) => unknown;
const X = '55555555-6666-4777-8888-999999999999';
const Y = '66666666-6666-4777-8888-999999999999';
const PW = 'senha-longa-1';
const ORG = { id: X, name: 'Casa', slug: 'casa', default_role: 'member', audit_retention_days: 365, created_at: 'x' };
const GROUP = { id: X, slug: 'eng', name: 'Eng', parent_id: null, depth: 1, members: 1, created_at: 'x' };
const PROVIDER = { id: X, slug: 'gh', display_name: 'GitHub', kind: 'github', issuer: 'https://github.com', client_id: 'c', client_secret_set: true, config: {}, enabled: false, access_requests: true, rules: { unmatched: 'ask', items: [{ id: Y, domain: 'velho.example', action: 'block', group_ids: [] }] } };
const ROLE = { id: Y, name: 'Admin', capabilities: ['*'] };
const oidc = { preset: 'google', name: 'Google', client_id: 'c', client_secret: 'k' };

/** action, its form, the route's [id], and the write it must send. */
const TABLE: [string, unknown, Record<string, string>, string | null, string][] = [
	['password reset', person.password, { mode: 'definir', password: 'palavra-longa-9', password_repeat: 'palavra-longa-9' }, USER_ID, `POST /users/${USER_ID}/password`],
	['make server admin', person.serverAdmin, { enabled: 'true' }, USER_ID, `POST /users/${USER_ID}/server-admin`],
	['remove server admin', person.serverAdmin, { enabled: 'false' }, USER_ID, `POST /users/${USER_ID}/server-admin`],
	['second factor reset', person.mfaReset, { confirm: 'ana' }, USER_ID, `POST /users/${USER_ID}/mfa/reset`],
	['organization create', org.create, { name: 'Casa', slug: 'casa', default_role: 'member', retention: '365', owners: 'ana' }, null, 'POST /org'],
	['organization delete', org.delete, { confirm: 'casa' }, null, 'DELETE /org'],
	['organization owner role', org.role, { user: USER_ID, role: 'owner' }, null, `PATCH /org/members/${USER_ID}`],
	['organization admin role', org.role, { user: USER_ID, role: 'admin' }, null, `PATCH /org/members/${USER_ID}`],
	['group delete', group.delete, { confirm: 'eng' }, X, `DELETE /groups/${X}`],
	['group re-parent', group.reparent, { parent: Y }, X, `POST /groups/${X}/parent`],
	['group add (self too)', group.member, { user: USER_ID, role: 'member' }, X, `PUT /groups/${X}/members/${USER_ID}`],
	['group owner', group.member, { user: USER_ID, role: 'owner' }, X, `PUT /groups/${X}/members/${USER_ID}`],
	['group remove member', group.removeMember, { user: USER_ID }, X, `DELETE /groups/${X}/members/${USER_ID}`],
	['grant add or change', book.grant, { subject_kind: 'group', subject_id: X, role_id: Y }, VAULT_ID, `PUT /vaults/${VAULT_ID}/grants`],
	['grant remove', book.deleteGrant, { grant: X }, VAULT_ID, `DELETE /vaults/${VAULT_ID}/grants/${X}`],
	['self-add to a book', book.selfAdd, { role_id: Y }, VAULT_ID, `POST /vaults/${VAULT_ID}/self-add`],
	['book kind', book.kind, { kind: 'org' }, VAULT_ID, `PATCH /vaults/${VAULT_ID}`],
	['book owning group', book.kind, { kind: 'group', group_id: X }, VAULT_ID, `PATCH /vaults/${VAULT_ID}`],
	['book role', book.member, { user: USER_ID, role_id: Y }, VAULT_ID, `PUT /vaults/${VAULT_ID}/members/${USER_ID}`],
	['book role remove', book.removeMember, { user: USER_ID }, VAULT_ID, `DELETE /vaults/${VAULT_ID}/members/${USER_ID}`],
	['password_login policy', policies.set, { key: 'password_login', value: 'disabled' }, null, 'PUT /policies/password_login'],
	['registration policy', policies.set, { key: 'registration', value: 'open' }, null, 'PUT /policies/registration'],
	['provider create', newProvider.default, oidc, null, 'POST /providers'],
	['provider edit', provider.save, { name: 'GitHub', client_id: 'c' }, X, `PATCH /providers/${X}`],
	['provider on, list', providers.toggle, { provider: X, enabled: 'true' }, null, `PATCH /providers/${X}`],
	['provider on, page', provider.toggle, { enabled: 'true' }, X, `PATCH /providers/${X}`],
	['provider delete, list', providers.delete, { provider: X, confirm: 'gh' }, null, `DELETE /providers/${X}`],
	['provider delete, page', provider.delete, { confirm: 'gh' }, X, `DELETE /providers/${X}`],
	['mapping add', provider.map, { value: 'acme/eng', group: Y }, X, `PUT /providers/${X}/mappings`],
	['mapping remove', provider.unmap, { mapping: Y }, X, `DELETE /providers/${X}/mappings/${Y}`],
	['access rule add', provider.rule, { domain: 'exemplo.com', action: 'ask' }, X, `PATCH /providers/${X}`],
	['access rule remove', provider.unrule, { domain: 'velho.example' }, X, `PATCH /providers/${X}`],
	['other domains', provider.others, { value: 'block' }, X, `PATCH /providers/${X}`],
	['keep requests', provider.records, { value: 'off' }, X, `PATCH /providers/${X}`],
	['request approve', requests.approve, { request: X, username: 'ana' }, null, `POST /sso/requests/${X}/approve`],
	['request link', requests.link, { request: X, user: USER_ID }, null, `POST /sso/requests/${X}/link`],
	['request block', requests.block, { request: X }, null, `POST /sso/requests/${X}/block`],
	['request unblock', requests.unblock, { request: X }, null, `POST /sso/requests/${X}/unblock`],
	['request forget', requests.forget, { request: X }, null, `DELETE /sso/requests/${X}`]
];

const reads = {
	'GET /org': () => json(ORG),
	[`GET /groups/${X}`]: () => json(GROUP),
	[`GET /users/${USER_ID}`]: () => json(user()),
	[`GET /vaults/${VAULT_ID}`]: () => json(vault()),
	[`GET /providers/${X}`]: () => json(PROVIDER)
};

/** A plausible 2xx for each write: 204 for the ones without a body. */
function answer(write: string): Response {
	if (write === 'POST /org') return json(ORG, 201);
	if (write.endsWith('/mfa/reset')) return json({ factors: 1 });
	if (write === `PATCH /vaults/${VAULT_ID}`) return json(vault());
	if (write === `PUT /vaults/${VAULT_ID}/grants`) return json({ id: X, subject_kind: 'group', subject_id: X, role_id: Y, role: 'Admin', no_inherit: false, created_at: 'x' });
	if (write.startsWith(`PUT /vaults/${VAULT_ID}/members`)) return json({ user: { id: USER_ID, username: 'ana' }, display_name: 'Ana', role: ROLE, owner: false, joined_at: '2026-12-01T00:00:00Z' });
	if (write.endsWith('/providers') || write.startsWith('PATCH /providers')) return json(PROVIDER, 201);
	if (/\/sso\/requests\/.*\/(approve|link)$/.test(write)) return json({ user: { id: USER_ID, username: 'ana' }, link: { expires_at: '2026-12-29T10:00:00Z' } });
	return new Response(null, { status: 204 });
}

afterEach(() => vi.unstubAllGlobals());

describe('actions behind a step-up', () => {
	for (const [name, action, form, id, write] of TABLE) {
		const event = (extra: Record<string, string> = {}, session = liveSession()) =>
			actionEvent({ path: '/', params: id ? { id } : {}, form: { ...form, ...extra }, session });

		it(`${name}: 428 asks the password, then the same change goes again`, async () => {
			let stepped = false;
			const bodies: unknown[] = [];
			const routes = {
				...reads,
				'POST /step-up': () => ((stepped = true), json({ expires_at: 'x' })),
				[write]: (c: { body: unknown }) => {
					bodies.push(c.body);
					return stepped ? answer(write) : json({ error: 'step_up_required' }, 428);
				}
			};
			fakeApi(routes);
			const first = await outcome(() => (action as Any)(event() as never));
			expect(first.value).toMatchObject({ status: 428, data: { ok: false, stepUp: true, message: pt.errors.stepUp } });

			const api = fakeApi(routes);
			const again = await outcome(() => (action as Any)(event({ stepup_password: PW }) as never));
			expect(again.redirect ?? again.value).toMatchObject(again.redirect ? { status: 303 } : { ok: true });
			expect(again.redirect?.location ?? '').not.toContain('/entrar');
			const sent = api.calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url.pathname.replace('/admin/v1', '')}`);
			expect(sent).toEqual(['POST /step-up', write]);
			expect(bodies[1]).toEqual(bodies[0]);
			expect(JSON.stringify([first, again])).not.toContain(PW);
		});

		it(`${name}: refused after the password was accepted, it says that the password and the code are used`, async () => {
			const routes = { ...reads, 'POST /step-up': () => json({ expires_at: 'x' }), [write]: () => json({ error: 'invalid', detail: 'x' }, 422) };
			fakeApi(routes);
			const used = await outcome(() => (action as Any)(event({ stepup_password: PW, stepup_code: '123456' }) as never));
			expect(used.value).toMatchObject({ data: { ok: false, passed: true } });
			expect(JSON.stringify(used)).not.toMatch(new RegExp(`${PW}|123456`));
			// Without one there is nothing used, and a refusal that asks for it again is not one.
			expect((await outcome(() => (action as Any)(event() as never))).value).not.toHaveProperty('data.passed');
			fakeApi({ ...routes, [write]: () => json({ error: 'step_up_required' }, 428) });
			expect((await outcome(() => (action as Any)(event({ stepup_password: PW }) as never))).value).not.toHaveProperty('data.passed');
		});

		it(`${name}: a token is told that a person must sign in, and stays signed in`, async () => {
			fakeApi({ ...reads, [write]: () => json({ error: 'session_required' }, 403) });
			const r = await outcome(() => (action as Any)(event() as never));
			expect(r.redirect).toBeUndefined();
			expect(r.value).toMatchObject({ status: 403, data: { ok: false, sessionRequired: true, message: pt.errors.sessionRequired } });
		});
	}
});
