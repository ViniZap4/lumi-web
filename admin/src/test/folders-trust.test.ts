// LUMI-351 restricted-folder writes (SPEC-ENTERPRISE §8.2, §8.9, §15.1) and E6 trusted servers (§14.2, §14.4, §14.6)
// through the BFF, against a fake admin API: request shapes, step-up, typed confirmations, the error codes, the
// re-auth refusal, the feature probe that hides the rail item, and the rule that a pending (unverified) key is never
// pinned from the panel.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pt } from '#lib/i18n/index.ts';
import { forgetFeatures, features } from '#lib/server/features.ts';
import { sessions } from '#lib/server/sessions.ts';
import { actions as vaultActions } from '../routes/(painel)/cofres/[id]/+page.server.ts';
import { actions as trustActions, load as trustLoad } from '../routes/(painel)/federacoes/confianca/+page.server.ts';
import { TOKEN_ID, USER_ID, VAULT_ID, fakeApi, json, noContent, vault } from './fake-api.ts';
import { actionEvent, outcome } from './event.ts';

type Any = (e: never) => unknown;
const run = (fn: unknown, ev: unknown) => outcome(() => (fn as Any)(ev as never));

const GROUP = '22222222-3333-4444-8555-666666666666';
const RULE = '33333333-4444-4555-8666-777777777777';
const TRUST = '44444444-5555-4666-8777-888888888888';
const FP = 'a1b2 c3d4 e5f6 0718 293a 4b5c 6d7e 8f90';
const FP2 = '0000 1111 2222 3333 4444 5555 6666 7777';
const KEY = 'ab'.repeat(32);
const PEER = 'https://lumi.parceiro.example';

/** An action event whose body may repeat a field (the allow-list rows). */
function formEvent(path: string, entries: [string, string][], params: Record<string, string> = {}) {
	const ev = actionEvent({ path, params });
	const body = new URLSearchParams(entries);
	return { ...ev, request: new Request(`https://lumi-admin.tail1234.ts.net${path}`, { method: 'POST', body }) };
}

const folderPath = `/cofres/${VAULT_ID}`;
const params = { id: VAULT_ID };
const rules = (acl: unknown[] = [{ subject_kind: 'user', subject_id: USER_ID, level: 'write' }]) =>
	json({ rules: [{ id: RULE, prefix: 'RH/', notes: 3, acl }] });

afterEach(() => {
	vi.unstubAllGlobals();
	forgetFeatures();
});

describe('restricted folders: writes (LUMI-351)', () => {
	const createForm: [string, string][] = [
		['prefix', ' /RH//Salários '],
		['acl_kind', 'user'],
		['acl_subject', USER_ID],
		['acl_level', 'write'],
		['acl_kind', 'org'],
		['acl_subject', ''],
		['acl_level', 'read']
	];

	it('creates a rule with PUT /vaults/{id}/folders: normalised prefix, the whole acl, no id', async () => {
		const api = fakeApi({
			[`GET /vaults/${VAULT_ID}`]: () => json(vault({ kind: 'org' })),
			[`PUT /vaults/${VAULT_ID}/folders`]: () => json({ id: RULE, prefix: 'RH/Salários/', rekeyed: 2 }, 201)
		});
		const r = await run(vaultActions.folderSave, formEvent(folderPath, createForm, params));
		expect(r.value).toMatchObject({ ok: true });
		const put = api.calls.find((c) => c.method === 'PUT')!;
		expect(put.url.pathname).toBe(`/admin/v1/vaults/${VAULT_ID}/folders`);
		expect(put.body).toEqual({
			prefix: 'RH/Salários/',
			acl: [
				{ subject_kind: 'user', subject_id: USER_ID, level: 'write' },
				{ subject_kind: 'org', level: 'read' }
			]
		});
	});

	it('refuses before the API: a path escape, an empty list, a list with no manager, a subject twice', async () => {
		const api = fakeApi({});
		const bad: [string, string][][] = [
			[['prefix', '../x'], ['acl_kind', 'user'], ['acl_subject', USER_ID], ['acl_level', 'write']],
			[['prefix', 'RH/']],
			[['prefix', 'RH/'], ['acl_kind', 'user'], ['acl_subject', USER_ID], ['acl_level', 'read']],
			[['prefix', 'RH/'], ['acl_kind', 'user'], ['acl_subject', USER_ID], ['acl_level', 'write'], ['acl_kind', 'user'], ['acl_subject', USER_ID], ['acl_level', 'read']],
			[['prefix', 'RH/'], ['acl_kind', 'remote_user'], ['acl_subject', USER_ID], ['acl_level', 'write']]
		];
		for (const form of bad) {
			const r = await run(vaultActions.folderSave, formEvent(folderPath, form, params));
			expect(r.value).toMatchObject({ status: 400 });
		}
		expect(api.calls).toHaveLength(0);
	});

	it('never writes a rule on a personal book (metadata only, §7.2)', async () => {
		const api = fakeApi({ [`GET /vaults/${VAULT_ID}`]: () => json(vault({ kind: 'personal' })) });
		const r = await run(vaultActions.folderSave, formEvent(folderPath, createForm, params));
		expect(r.value).toMatchObject({ status: 400, data: { message: pt.vaults.detail.folders.personal } });
		expect(api.calls.some((c) => c.method === 'PUT')).toBe(false);
	});

	it('asks for the password on 428, then steps up and sends the same rule', async () => {
		let stepped = false;
		const routes = {
			[`GET /vaults/${VAULT_ID}`]: () => json(vault({ kind: 'org' })),
			'POST /step-up': () => {
				stepped = true;
				return json({ expires_at: '2099-01-01T00:00:00Z' });
			},
			[`PUT /vaults/${VAULT_ID}/folders`]: () =>
				stepped ? json({ id: RULE, prefix: 'RH/Salários/', rekeyed: 0 }, 201) : json({ error: 'step_up_required' }, 428)
		};
		fakeApi(routes);
		const first = await run(vaultActions.folderSave, formEvent(folderPath, createForm, params));
		expect(first.value).toMatchObject({ status: 428, data: { stepUp: true } });
		const api = fakeApi(routes);
		const again = await run(vaultActions.folderSave, formEvent(folderPath, [...createForm, ['stepup_password', 'senha-longa-1']], params));
		expect(again.value).toMatchObject({ ok: true });
		expect(api.calls.map((c) => `${c.method} ${c.url.pathname}`)).toContain('POST /admin/v1/step-up');
		expect(JSON.stringify(again.value)).not.toContain('senha-longa-1');
	});

	it('names the server refusals: rule_lockout, rule_exists, invalid_prefix', async () => {
		for (const [status, code] of [[409, 'rule_lockout'], [409, 'rule_exists'], [422, 'invalid_prefix']] as const) {
			fakeApi({
				[`GET /vaults/${VAULT_ID}`]: () => json(vault({ kind: 'org' })),
				[`PUT /vaults/${VAULT_ID}/folders`]: () => json({ error: code }, status)
			});
			const r = await run(vaultActions.folderSave, formEvent(folderPath, createForm, params));
			expect(r.value).toMatchObject({ status, data: { message: pt.errors.codes[code] } });
		}
	});

	it('says the server cannot take the change when a create answers 404 (older server)', async () => {
		fakeApi({ [`GET /vaults/${VAULT_ID}`]: () => json(vault({ kind: 'org' })) });
		const r = await run(vaultActions.folderSave, formEvent(folderPath, createForm, params));
		expect(r.value).toMatchObject({ status: 404, data: { message: pt.vaults.detail.folders.form.unsupported } });
	});

	it('says the server cannot take the change when the write answers 405', async () => {
		fakeApi({
			[`GET /vaults/${VAULT_ID}`]: () => json(vault({ kind: 'org' })),
			[`PUT /vaults/${VAULT_ID}/folders`]: () => json({ error: 'method_not_allowed' }, 405)
		});
		const r = await run(vaultActions.folderSave, formEvent(folderPath, createForm, params));
		expect(r.value).toMatchObject({ status: 405, data: { message: pt.vaults.detail.folders.form.unsupported } });
	});

	it('403 reauth_required offers a fresh sign-in and keeps the panel signed in', async () => {
		const ev = formEvent(folderPath, createForm, params);
		fakeApi({
			[`GET /vaults/${VAULT_ID}`]: () => json(vault({ kind: 'org' })),
			[`PUT /vaults/${VAULT_ID}/folders`]: () => json({ error: 'reauth_required' }, 403)
		});
		const r = await run(vaultActions.folderSave, ev);
		expect(r.value).toMatchObject({ status: 403, data: { reauth: true, message: pt.errors.codes.reauth_required } });
		expect(sessions.get(ev.locals.session!.id)).not.toBeNull();
	});

	it('edits a rule by id and keeps its prefix', async () => {
		const api = fakeApi({
			[`GET /vaults/${VAULT_ID}`]: () => json(vault({ kind: 'org' })),
			[`GET /vaults/${VAULT_ID}/folders`]: () => rules(),
			[`PUT /vaults/${VAULT_ID}/folders`]: () => json({ id: RULE, prefix: 'RH/', rekeyed: 0 })
		});
		const form: [string, string][] = [['rule', RULE], ['prefix', 'RH/'], ['acl_kind', 'group'], ['acl_subject', GROUP], ['acl_level', 'write']];
		const r = await run(vaultActions.folderSave, formEvent(folderPath, form, params));
		expect(r.value).toMatchObject({ ok: true });
		expect(api.calls.find((c) => c.method === 'PUT')!.body).toEqual({ id: RULE, prefix: 'RH/', acl: [{ subject_kind: 'group', subject_id: GROUP, level: 'write' }] });
	});

	it('deletes only after the exact prefix is typed', async () => {
		const routes = {
			[`GET /vaults/${VAULT_ID}/folders`]: () => rules(),
			[`DELETE /vaults/${VAULT_ID}/folders/${RULE}`]: () => noContent()
		};
		let api = fakeApi(routes);
		const wrong = await run(vaultActions.folderDelete, formEvent(folderPath, [['rule', RULE], ['confirm', 'rh/']], params));
		expect(wrong.value).toMatchObject({ status: 400 });
		expect(api.calls.some((c) => c.method === 'DELETE')).toBe(false);
		api = fakeApi(routes);
		const ok = await run(vaultActions.folderDelete, formEvent(folderPath, [['rule', RULE], ['confirm', 'RH/']], params));
		expect(ok.value).toMatchObject({ ok: true });
		expect(api.calls.at(-1)!.url.pathname).toBe(`/admin/v1/vaults/${VAULT_ID}/folders/${RULE}`);
	});

	it('adds a manager only on group and org books, with POST …/managers', async () => {
		const form: [string, string][] = [['rule', RULE], ['subject_kind', 'user'], ['subject_id', USER_ID]];
		let api = fakeApi({ [`GET /vaults/${VAULT_ID}`]: () => json(vault({ kind: 'standard' })) });
		const refused = await run(vaultActions.folderManager, formEvent(folderPath, form, params));
		expect(refused.value).toMatchObject({ status: 400, data: { message: pt.vaults.detail.folders.manager.onlyShared } });
		expect(api.calls.some((c) => c.method === 'POST')).toBe(false);
		api = fakeApi({
			[`GET /vaults/${VAULT_ID}`]: () => json(vault({ kind: 'group', group: { id: GROUP, slug: 'rh', name: 'RH' } })),
			[`GET /vaults/${VAULT_ID}/folders`]: () => rules([]),
			[`POST /vaults/${VAULT_ID}/folders/${RULE}/managers`]: () => noContent()
		});
		const ok = await run(vaultActions.folderManager, formEvent(folderPath, form, params));
		expect(ok.value).toMatchObject({ ok: true });
		expect(api.calls.at(-1)!.body).toEqual({ subject_kind: 'user', subject_id: USER_ID });
	});
});

// ---- trusted servers ---------------------------------------------------------------------

function trust(over: Record<string, unknown> = {}) {
	return {
		id: TRUST,
		url: PEER,
		public_key: KEY,
		fingerprint: FP,
		org_name: '',
		trust_level: 'link',
		ceiling: null,
		allowed_subjects: null,
		expires_at: null,
		status: 'active',
		approved_by: USER_ID,
		approved_at: '2026-12-01T10:00:00Z',
		links: 2,
		links_key_mismatch: 0,
		...over
	};
}
const list = (items: unknown[] = [trust()]) => json({ items, self: { fingerprint: FP2, url: 'https://lumi.local.example' } });
const trustPath = '/federacoes/confianca';
const settingsForm: [string, string][] = [['trust_level', 'link'], ['ceiling_mode', 'none'], ['allowed_subjects', ''], ['expires', ''], ['org_name', '']];

describe('trusted servers (E6)', () => {
	it('shows a notice, not an error, when the server has no E6 routes', async () => {
		fakeApi({});
		const r = await run(trustLoad, actionEvent({ path: trustPath }));
		expect(r.value).toEqual({ available: false });
	});

	it('loads trusts, the own fingerprint, health and book names', async () => {
		fakeApi({
			'GET /trusted-servers': () => list([trust({ unverified_pending_fingerprint: FP2, pending_at: '2026-12-16T10:00:00Z' })]),
			'GET /federation/health': () =>
				json({ items: [{ vault_id: VAULT_ID, peer_url: PEER, frames_in: 4, frames_out: 9, last_frame_at: null, denied: { folder: 1 }, connected: true }] })
		});
		const r = (await run(trustLoad, actionEvent({ path: trustPath }))).value as Record<string, unknown>;
		expect(r.available).toBe(true);
		expect(r.self).toEqual({ fingerprint: FP2, url: 'https://lumi.local.example' });
		expect((r.trusts as { pendingFingerprint: string }[])[0].pendingFingerprint).toBe(FP2);
		expect((r.health as { denied: Record<string, number> }[])[0].denied).toEqual({ folder: 1 });
	});

	it('approves with the fingerprint the operator typed; a malformed one never reaches the API', async () => {
		let api = fakeApi({});
		const bad = await run(trustActions.approve, formEvent(trustPath, [['url', PEER], ['fingerprint', 'a1b2 c3d4'], ...settingsForm]));
		expect(bad.value).toMatchObject({ status: 400, data: { message: pt.trust.form.badFingerprint } });
		expect(api.calls).toHaveLength(0);
		api = fakeApi({ 'POST /trusted-servers': () => json(trust(), 201) });
		const ok = await run(trustActions.approve, formEvent(trustPath, [['url', `${PEER}/`], ['fingerprint', FP.toUpperCase()], ...settingsForm]));
		expect(ok.value).toMatchObject({ ok: true });
		expect(api.calls[0].body).toEqual({ url: PEER, fingerprint: FP.toUpperCase(), trust_level: 'link' });
	});

	it('refuses an address with credentials, a query or another scheme', async () => {
		const api = fakeApi({});
		for (const url of ['https://u:p@lumi.parceiro.example', `${PEER}/?x=1`, 'javascript:alert(1)', 'ftp://lumi.parceiro.example']) {
			const r = await run(trustActions.approve, formEvent(trustPath, [['url', url], ['fingerprint', FP], ...settingsForm]));
			expect(r.value).toMatchObject({ status: 400, data: { message: pt.trust.form.badUrl } });
		}
		expect(api.calls).toHaveLength(0);
	});

	it('names fingerprint_mismatch and needs step-up (428)', async () => {
		fakeApi({ 'POST /trusted-servers': () => json({ error: 'fingerprint_mismatch' }, 409) });
		const r = await run(trustActions.approve, formEvent(trustPath, [['url', PEER], ['fingerprint', FP], ...settingsForm]));
		expect(r.value).toMatchObject({ status: 409, data: { message: pt.errors.codes.fingerprint_mismatch } });
		fakeApi({ 'POST /trusted-servers': () => json({ error: 'step_up_required' }, 428) });
		const s = await run(trustActions.approve, formEvent(trustPath, [['url', PEER], ['fingerprint', FP], ...settingsForm]));
		expect(s.value).toMatchObject({ status: 428, data: { stepUp: true } });
	});

	it('changes only what changed; an unchanged form is refused without a PATCH', async () => {
		let api = fakeApi({ 'GET /trusted-servers': () => list([trust({ expires_at: '2026-01-01T00:00:00Z', status: 'expired' })]) });
		const same: [string, string][] = [['trust', TRUST], ['trust_level', 'link'], ['ceiling_mode', 'none'], ['allowed_subjects', ''], ['expires', '2026-01-01'], ['org_name', '']];
		const none = await run(trustActions.update, formEvent(trustPath, same));
		expect(none.value).toMatchObject({ status: 400, data: { message: pt.trust.form.nothing } });
		expect(api.calls.some((c) => c.method === 'PATCH')).toBe(false);
		api = fakeApi({
			'GET /trusted-servers': () => list(),
			[`PATCH /trusted-servers/${TRUST}`]: () => json(trust({ trust_level: 'link_groups' }))
		});
		const form: [string, string][] = [
			['trust', TRUST],
			['trust_level', 'link_groups'],
			['ceiling_mode', 'set'],
			['ceiling', 'note.read'],
			['ceiling', 'note.comment'],
			['allowed_subjects', `group:eng@${PEER}\n*@lumi.parceiro.example`],
			['expires', '2099-06-30'],
			['org_name', '']
		];
		const ok = await run(trustActions.update, formEvent(trustPath, form));
		expect(ok.value).toMatchObject({ ok: true });
		expect(api.calls.find((c) => c.method === 'PATCH')!.body).toEqual({
			trust_level: 'link_groups',
			ceiling: ['note.read', 'note.comment'],
			allowed_subjects: [`group:eng@${PEER}`, `*@${PEER}`],
			expires_at: '2099-06-30T23:59:59Z'
		});
	});

	it('refuses subjects of another server and unknown capabilities before the API', async () => {
		const api = fakeApi({ 'GET /trusted-servers': () => list() });
		const other = await run(trustActions.update, formEvent(trustPath, [['trust', TRUST], ...settingsForm.filter(([k]) => k !== 'allowed_subjects'), ['allowed_subjects', 'ana@https://outro.example']]));
		expect(other.value).toMatchObject({ status: 400 });
		const cap = await run(trustActions.update, formEvent(trustPath, [['trust', TRUST], ['trust_level', 'link'], ['ceiling_mode', 'set'], ['ceiling', 'admin.everything'], ['allowed_subjects', ''], ['expires', ''], ['org_name', '']]));
		expect(cap.value).toMatchObject({ status: 400, data: { message: pt.trust.form.badCeiling } });
		expect(api.calls.some((c) => c.method === 'PATCH')).toBe(false);
	});

	it('revokes only after the host is typed', async () => {
		const routes = { 'GET /trusted-servers': () => list(), [`DELETE /trusted-servers/${TRUST}`]: () => noContent() };
		let api = fakeApi(routes);
		const wrong = await run(trustActions.revoke, formEvent(trustPath, [['trust', TRUST], ['confirm', 'lumi.parceiro']]));
		expect(wrong.value).toMatchObject({ status: 400, data: { message: pt.trust.revokeDialog.typeError } });
		expect(api.calls.some((c) => c.method === 'DELETE')).toBe(false);
		api = fakeApi(routes);
		const ok = await run(trustActions.revoke, formEvent(trustPath, [['trust', TRUST], ['confirm', 'lumi.parceiro.example']]));
		expect(ok.value).toMatchObject({ ok: true });
		expect(api.calls.at(-1)!.url.pathname).toBe(`/admin/v1/trusted-servers/${TRUST}`);
	});

	it('re-pins only a key and fingerprint the operator typed, never the unverified pending key', async () => {
		const routes = {
			'GET /trusted-servers': () => list([trust({ unverified_pending_fingerprint: FP2, pending_at: '2026-12-16T10:00:00Z' })]),
			[`POST /trusted-servers/${TRUST}/repin`]: () => json(trust())
		};
		let api = fakeApi(routes);
		// No key typed: refused, even though the server holds a pending key for this peer.
		const none = await run(trustActions.repin, formEvent(trustPath, [['trust', TRUST], ['public_key', ''], ['fingerprint', FP2]]));
		expect(none.value).toMatchObject({ status: 400, data: { message: pt.trust.form.badKey } });
		expect(api.calls).toHaveLength(0);
		api = fakeApi(routes);
		const ok = await run(trustActions.repin, formEvent(trustPath, [['trust', TRUST], ['public_key', KEY.toUpperCase()], ['fingerprint', FP]]));
		expect(ok.value).toMatchObject({ ok: true });
		expect(api.calls.at(-1)!.body).toEqual({ public_key: KEY, fingerprint: FP });
	});
});

describe('feature probe (the rail hides E6 on older servers)', () => {
	it('reads 404 as absent, 200 as present, and probes once a minute per session', async () => {
		const ev = actionEvent({ path: '/' });
		let api = fakeApi({});
		expect(await features(ev)).toEqual({ trust: false });
		forgetFeatures();
		api = fakeApi({ 'GET /trusted-servers': () => list([]) });
		expect(await features(ev)).toEqual({ trust: true });
		expect(await features(ev)).toEqual({ trust: true });
		expect(api.calls).toHaveLength(1);
		const later = await features(ev, () => Date.now() + 61_000);
		expect(later).toEqual({ trust: true });
		expect(api.calls).toHaveLength(2);
	});

	it('never probes without a session and never signs out on a failure', async () => {
		const api = fakeApi({ 'GET /trusted-servers': () => json({ error: 'unauthorized' }, 401) });
		expect(await features(actionEvent({ path: '/', session: null }))).toEqual({ trust: false });
		expect(api.calls).toHaveLength(0);
		const ev = actionEvent({ path: '/' });
		expect(await features(ev)).toEqual({ trust: false });
		expect(sessions.get(ev.locals.session!.id)).not.toBeNull();
		expect(TOKEN_ID).toBeDefined();
	});
});
