// Policies page, server side (SPEC-ADMIN §3.9): the real routes GET /policies and PUT /policies/{key}, the account
// creation policy with its step-up, and an older server without it. Fixtures are the shapes of admin-v1.yaml
// `LoginPolicies`.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodePolicies, shortDuration } from '#lib/enterprise.ts';
import { pt } from '#lib/i18n/index.ts';
import { sessions } from '#lib/server/sessions.ts';
import { actions, load } from '../routes/(painel)/politicas/+page.server.ts';
import { TOKEN_ID, USER_ID, fakeApi, json } from './fake-api.ts';
import { actionEvent, outcome } from './event.ts';

const run = (fn: unknown, ev: unknown) => outcome(() => (fn as (e: never) => unknown)(ev as never));

const OLD = { password_login: 'enabled', sso_session_ttl: '12h0m0s' };
const POLICIES = { ...OLD, registration: 'invite-only', registration_source: 'env' };

const person = () =>
	sessions.create('lps_' + 'B'.repeat(43), { id: TOKEN_ID, name: 'ana', expiresAt: Number.MAX_SAFE_INTEGER, kind: 'session', userId: USER_ID, username: 'ana' });
const set = (form: Record<string, string>) => run(actions.set, actionEvent({ path: '/politicas', form, session: person() }));

afterEach(() => vi.unstubAllGlobals());

describe('decodePolicies', () => {
	it('reads the policies object, with and without the account creation policy', () => {
		expect(decodePolicies(POLICIES)).toEqual({
			registration: { value: 'invite-only', source: 'env' }, passwordLogin: 'enabled', ssoSessionTtl: '12h0m0s'
		});
		expect(decodePolicies(OLD).registration).toBeNull();
	});

	it('refuses a changed contract instead of showing a wrong policy', () => {
		expect(() => decodePolicies({ ...POLICIES, registration: 'maybe' })).toThrow();
		expect(() => decodePolicies({ ...POLICIES, registration_source: undefined })).toThrow();
		expect(() => decodePolicies({ items: [] })).toThrow();
	});

	it('shortens a Go duration for reading', () => {
		expect(['12h0m0s', '1h30m0s', '1h0m30s', '720h0m0s'].map(shortDuration)).toEqual(['12h', '1h30m', '1h0m30s', '720h']);
	});
});

describe('load', () => {
	it('reads GET /policies', async () => {
		const api = fakeApi({ 'GET /policies': () => json(POLICIES) });
		const r = await run(load, actionEvent({ path: '/politicas' }));
		expect(r.value).toMatchObject({ policies: { registration: { value: 'invite-only', source: 'env' } } });
		expect(api.calls.map((c) => c.url.pathname).sort()).toEqual(['/admin/v1/org', '/admin/v1/policies']);
	});
});

describe('set', () => {
	it('opening account creation asks for the step-up, then sends the change again', async () => {
		let stepped = false;
		const api = fakeApi({
			'POST /step-up': () => {
				stepped = true;
				return json({ expires_at: 'x' });
			},
			'PUT /policies/registration': () =>
				stepped ? json({ ...POLICIES, registration: 'open', registration_source: 'panel' }) : json({ error: 'step_up_required' }, 428)
		});
		const form = { key: 'registration', value: 'open' };
		expect((await set(form)).value).toMatchObject({ status: 428, data: { stepUp: true } });
		expect((await set({ ...form, stepup_password: 'pw-pw-pw-pw' })).value).toEqual({ ok: true, message: pt.policies.saved });
		expect(api.calls.map((c) => `${c.method} ${c.url.pathname.slice('/admin/v1'.length)}`)).toEqual([
			'PUT /policies/registration', 'POST /step-up', 'PUT /policies/registration'
		]);
		expect(api.calls[2].body).toEqual({ value: 'open' });
	});

	it('closing it is one call, with no password', async () => {
		const api = fakeApi({ 'PUT /policies/registration': () => json({ ...POLICIES, registration_source: 'panel' }) });
		expect((await set({ key: 'registration', value: 'invite-only' })).value).toMatchObject({ ok: true });
		expect(api.calls).toHaveLength(1);
		expect(api.calls[0].body).toEqual({ value: 'invite-only' });
	});

	it('changing password sign-in asks for the step-up, then sends the change again (SPEC-ENTERPRISE §15.2)', async () => {
		let stepped = false;
		const api = fakeApi({
			'POST /step-up': () => {
				stepped = true;
				return json({ expires_at: 'x' });
			},
			'PUT /policies/password_login': () => (stepped ? json({ ...POLICIES, password_login: 'admin_only' }) : json({ error: 'step_up_required' }, 428))
		});
		const form = { key: 'password_login', value: 'admin_only' };
		expect((await set(form)).value).toMatchObject({ status: 428, data: { stepUp: true } });
		expect((await set({ ...form, stepup_password: 'pw-pw-pw-pw' })).value).toMatchObject({ ok: true });
		expect(api.calls.map((c) => c.method)).toEqual(['PUT', 'POST', 'PUT']);
		expect(api.calls[2].body).toEqual({ value: 'admin_only' });
	});

	it('password sign-in uses its own key and explains the lock-out guard', async () => {
		const api = fakeApi({ 'PUT /policies/password_login': () => json({ error: 'sso_admin_required' }, 409) });
		expect((await set({ key: 'password_login', value: 'disabled' })).value).toMatchObject({ status: 409, data: { message: pt.policies.ssoAdminRequired } });
		expect(api.calls[0].body).toEqual({ value: 'disabled' });
	});

	it.each([
		['mfa', 'required'],
		['sso_session_ttl', '1h'],
		['registration', 'closed'],
		['registration', 'enabled'],
		['constructor', 'open'],
		['', '']
	])('never sends %s=%s', async (key, value) => {
		const api = fakeApi({});
		expect((await set({ key, value })).value).toMatchObject({ status: 400, data: { message: pt.policies.invalid } });
		expect(api.calls).toHaveLength(0);
	});
});
