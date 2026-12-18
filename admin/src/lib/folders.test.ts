import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminClient } from './admin.ts';
import { decodeFolderRules } from './enterprise.ts';
import { editable, folderStateOf, managers, normalizePrefix, readACL, rowsOf, subjectName } from './folders.ts';
import { TOKEN, USER_ID, VAULT_ID, fakeApi, json } from '../test/fake-api.ts';

afterEach(() => vi.unstubAllGlobals());

const GROUP_ID = '22222222-3333-4444-8555-666666666666';
const RULE_A = '33333333-4444-4555-8666-777777777777';
const RULE_B = '44444444-5555-4666-8777-888888888888';
const client = () => new AdminClient('http://ts-api:8081/', TOKEN);

const body = {
	rules: [
		{
			id: RULE_B,
			prefix: 'rh/',
			notes: 4,
			acl: [
				{ subject_kind: 'user', subject_id: USER_ID, level: 'write' },
				{ subject_kind: 'group', subject_id: GROUP_ID, level: 'read' },
				{ subject_kind: 'org', level: 'read' }
			]
		},
		{ id: RULE_A, prefix: 'financeiro/', notes: 0, acl: [] }
	]
};

describe('restricted folders (admin, read-only)', () => {
	it('reads GET /vaults/{id}/folders and sorts by prefix', async () => {
		const api = fakeApi({ [`GET /vaults/${VAULT_ID}/folders`]: () => json(body) });
		const rules = await client().folderRules(VAULT_ID);
		expect(api.calls[0].url.pathname).toBe(`/admin/v1/vaults/${VAULT_ID}/folders`);
		expect(rules?.map((r) => r.prefix)).toEqual(['financeiro/', 'rh/']);
		expect(rules?.[1]).toEqual({
			id: RULE_B,
			prefix: 'rh/',
			notes: 4,
			acl: [
				{ subjectKind: 'user', subjectId: USER_ID, subjectRef: null, level: 'write' },
				{ subjectKind: 'group', subjectId: GROUP_ID, subjectRef: null, level: 'read' },
				{ subjectKind: 'org', subjectId: null, subjectRef: null, level: 'read' }
			]
		});
	});

	it('answers null on a 404 (older server or personal book), so the page shows a note', async () => {
		fakeApi({});
		expect(await client().folderRules(VAULT_ID)).toBeNull();
		expect(folderStateOf(null)).toEqual({ state: 'unavailable' });
		expect(folderStateOf([])).toEqual({ state: 'ok', rules: [] });
	});

	it('surfaces other failures as errors', async () => {
		fakeApi({ [`GET /vaults/${VAULT_ID}/folders`]: () => json({ error: 'internal' }, 500) });
		await expect(client().folderRules(VAULT_ID)).rejects.toBeDefined();
	});

	it('refuses a malformed id without calling the API', async () => {
		const api = fakeApi({});
		await expect(client().folderRules('../users')).rejects.toMatchObject({ kind: 'notFound' });
		expect(api.calls).toHaveLength(0);
	});

	it('rejects a broken contract: unknown kind or level, a user or group without id', () => {
		const rule = (acl: unknown) => ({ rules: [{ id: RULE_A, prefix: 'x/', notes: 1, acl: [acl] }] });
		expect(() => decodeFolderRules(rule({ subject_kind: 'remote', subject_id: USER_ID, level: 'read' }))).toThrow();
		expect(() => decodeFolderRules(rule({ subject_kind: 'user', subject_id: USER_ID, level: 'admin' }))).toThrow();
		expect(() => decodeFolderRules(rule({ subject_kind: 'group', level: 'read' }))).toThrow();
		expect(() => decodeFolderRules({ items: [] })).toThrow();
	});

	it('never carries a note path: only id, prefix, count and subjects survive decoding', () => {
		const raw = { rules: [{ ...body.rules[1], paths: ['financeiro/salarios.md'], titles: ['Salários'] }] };
		expect(JSON.stringify(decodeFolderRules(raw))).not.toContain('salarios');
	});

	it('names subjects from what the page loaded, else a short id', () => {
		const names = { users: new Map([[USER_ID, 'ana']]), groups: new Map<string, string>(), org: 'Organização' };
		const [u, g, o] = decodeFolderRules(body)[1].acl;
		expect(subjectName(u, names)).toBe('ana');
		expect(subjectName(g, names)).not.toBe(GROUP_ID);
		expect(GROUP_ID.startsWith(subjectName(g, names).replace(/…$/, ''))).toBe(true);
		expect(subjectName(o, names)).toBe('Organização');
	});
});

describe('restricted folders: the rule form (LUMI-351)', () => {
	const form = (rows: [string, string, string][]) => {
		const d = new FormData();
		for (const [k, s, l] of rows) {
			d.append('acl_kind', k);
			d.append('acl_subject', s);
			d.append('acl_level', l);
		}
		return d;
	};

	it('normalises a folder path and refuses escapes', () => {
		expect(normalizePrefix('RH')).toBe('RH/');
		expect(normalizePrefix(' /RH//Salários/ ')).toBe('RH/Salários/');
		expect(normalizePrefix('./RH')).toBeNull();
		expect(normalizePrefix('RH/../x')).toBeNull();
		expect(normalizePrefix('RH\\x')).toBeNull();
		expect(normalizePrefix('a\u0000b')).toBeNull();
		expect(normalizePrefix('   ')).toBeNull();
		expect(normalizePrefix('x'.repeat(600))).toBeNull();
	});

	it('reads rows in order and needs a manager', () => {
		expect(readACL(form([['user', USER_ID.toUpperCase(), 'write'], ['org', 'ignored', 'read']]))).toEqual({
			acl: [
				{ subjectKind: 'user', subjectId: USER_ID, level: 'write' },
				{ subjectKind: 'org', subjectId: null, level: 'read' }
			]
		});
		expect(readACL(form([]))).toEqual({ error: 'empty' });
		expect(readACL(form([['group', GROUP_ID, 'read']]))).toEqual({ error: 'noManager' });
		expect(readACL(form([['user', USER_ID, 'write'], ['user', USER_ID, 'read']]))).toEqual({ error: 'duplicate' });
		expect(readACL(form([['user', 'not-a-uuid', 'write']]))).toEqual({ error: 'acl' });
		expect(readACL(form([['remote_user', USER_ID, 'write']]))).toEqual({ error: 'acl' });
		expect(readACL(form([['user', USER_ID, 'admin']]))).toEqual({ error: 'acl' });
		const many = form(Array.from({ length: 201 }, () => ['org', '', 'write'] as [string, string, string]));
		expect(readACL(many)).toEqual({ error: 'acl' });
	});

	it('shows remote subjects but never rewrites a rule that holds them', () => {
		const [rule] = decodeFolderRules({
			rules: [{ id: RULE_A, prefix: 'x/', notes: 0, acl: [{ subject_kind: 'remote_group', subject_ref: 'eng@https://p.example', level: 'read' }, { subject_kind: 'user', subject_id: USER_ID, level: 'write' }] }]
		});
		expect(rule.acl[0]).toEqual({ subjectKind: 'remote_group', subjectId: null, subjectRef: 'eng@https://p.example', level: 'read' });
		expect(subjectName(rule.acl[0], { users: new Map(), groups: new Map(), org: 'Org' })).toBe('eng@https://p.example');
		expect(editable(rule)).toBe(false);
		expect(rowsOf(rule)).toEqual([{ kind: 'user', subject: USER_ID, level: 'write' }]);
		expect(managers(rule)).toHaveLength(1);
		expect(rowsOf(null)).toEqual([{ kind: 'user', subject: '', level: 'write' }]);
	});

	it('sends PUT, DELETE and POST …/managers with the documented shapes', async () => {
		const api = fakeApi({
			[`PUT /vaults/${VAULT_ID}/folders`]: () => json({ id: RULE_A, prefix: 'RH/', rekeyed: 1 }, 201),
			[`DELETE /vaults/${VAULT_ID}/folders/${RULE_A}`]: () => new Response(null, { status: 204 }),
			[`POST /vaults/${VAULT_ID}/folders/${RULE_A}/managers`]: () => new Response(null, { status: 204 })
		});
		const saved = await client().putFolderRule(VAULT_ID, { prefix: 'RH/', acl: [{ subjectKind: 'group', subjectId: GROUP_ID, level: 'write' }] });
		expect(saved).toEqual({ id: RULE_A, prefix: 'RH/', rekeyed: 1 });
		await client().deleteFolderRule(VAULT_ID, RULE_A);
		await client().addFolderManager(VAULT_ID, RULE_A, { kind: 'group', id: GROUP_ID });
		expect(api.calls.map((c) => [c.method, c.body])).toEqual([
			['PUT', { prefix: 'RH/', acl: [{ subject_kind: 'group', subject_id: GROUP_ID, level: 'write' }] }],
			['DELETE', undefined],
			['POST', { subject_kind: 'group', subject_id: GROUP_ID }]
		]);
		await expect(client().deleteFolderRule(VAULT_ID, '../x')).rejects.toMatchObject({ kind: 'notFound' });
	});
});

