import { describe, expect, it } from 'vitest';
import { accessChanges, actorOf, csvCell, csvRow, filterQuery, filtersOf, partiesOf, sentenceOf, sentenceText, targetOf } from './audit.ts';
import { loadBundle, pt } from './i18n/index.ts';
import { passwordProblem } from './rules.ts';
import { generatePassword } from './server/password.ts';
import { backTo, themeOf } from './theme.ts';

const url = (q: string) => new URL(`http://x/auditoria?${q}`);

describe('audit filters', () => {
	it('accepts a username or slug, to be resolved later', () => {
		expect(filtersOf(url('usuario=Ana&cofre=diario'))).toMatchObject({ user: 'ana', vault: 'diario', invalid: [] });
	});

	it('takes exact actions and prefix groups, nothing else', () => {
		expect(filtersOf(url('acao=auth.login_failed')).action).toBe('auth.login_failed');
		expect(filtersOf(url('acao=admin.*')).action).toBe('admin.*');
		for (const bad of ['auth.%', 'Auth.login', "x'; drop", 'a.*.b', '*']) {
			const f = filtersOf(url(`acao=${encodeURIComponent(bad)}`));
			expect(f.action, bad).toBe('');
			expect(f.invalid, bad).toEqual(['acao']);
		}
	});

	it('turns days into a Brasília-time range with an inclusive end', () => {
		const f = filtersOf(url('de=2026-11-01&ate=2026-11-30'));
		expect(f.since).toBe('2026-11-01T00:00:00-03:00');
		expect(f.until).toBe('2026-12-01T00:00:00-03:00');
		expect(filtersOf(url('de=2026-02-30')).invalid).toEqual(['de']);
		expect(filtersOf(url('de=2026-11-10&ate=2026-11-01'))).toMatchObject({ from: '2026-11-10', to: '', invalid: ['ate'] });
	});

	it('round-trips the filters into a query string without the cursor', () => {
		const f = filtersOf(url('escopo=admin&acao=auth.*&de=2026-11-01&antes=9'));
		expect(new URLSearchParams(filterQuery(f)).toString()).toBe(
			new URLSearchParams({ escopo: 'admin', acao: 'auth.*', de: '2026-11-01' }).toString()
		);
	});
});

describe('csv', () => {
	it('quotes every cell and defuses spreadsheet formulas', () => {
		expect(csvCell('ana')).toBe('"ana"');
		expect(csvCell('a "b"')).toBe('"a ""b"""');
		expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
		for (const lead of ['+', '-', '@', '\t', '\r']) expect(csvCell(`${lead}1`).startsWith(`"'`)).toBe(true);
		expect(csvCell(null)).toBe('""');
		expect(csvCell(42)).toBe('"42"');
	});

	it('writes one row per entry, with the label and the payload as JSON', () => {
		const row = csvRow({
			id: 7,
			createdAt: '2026-11-01T10:00:00Z',
			action: 'auth.login_failed',
			userId: null,
			vaultId: null,
			ip: '1.2.3.4',
			userAgent: '=cmd',
			payload: { reason: 'bad' }
		});
		expect(row).toBe(
			`"7","2026-11-01T10:00:00Z","auth.login_failed","Falha de login","","","1.2.3.4","'=cmd","{""reason"":""bad""}"`
		);
	});
});

describe('generated passwords', () => {
	it('always fit the server rules and do not repeat', () => {
		const seen = new Set<string>();
		for (let i = 0; i < 200; i++) {
			const pw = generatePassword();
			expect(pw).toMatch(/^[A-Za-z2-9]{5}(-[A-Za-z2-9]{5}){3}$/);
			expect(passwordProblem(pw)).toBeNull();
			seen.add(pw);
		}
		expect(seen.size).toBe(200);
	});
});

describe('theme', () => {
	it('keeps only known values and paths of this panel', () => {
		expect(themeOf('dark')).toBe('dark');
		expect(themeOf('light')).toBe('light');
		expect(themeOf('"><script>')).toBe('auto');
		expect(themeOf(undefined)).toBe('auto');
		expect(backTo('/usuarios?estado=locked')).toBe('/usuarios?estado=locked');
		for (const bad of ['//evil.example', 'https://evil.example', '/\\evil', '', null, '/a b']) {
			expect(backTo(bad), String(bad)).toBe('/');
		}
	});
});

describe('accessChanges', () => {
	it('keeps who gets in and what they may do, not sign-ins or note work', () => {
		const e = (action: string) => ({ id: 1, createdAt: '', action, userId: null, vaultId: null, ip: null, userAgent: null, payload: {} });
		const all = ['auth.login', 'member.add', 'note.create', 'grant.delete', 'admin.user.disable', 'admin.audit.export', 'vault.create', 'vault.kind_change', 'policy.set', 'org.member_role', 'admin.user.password', 'auth.mfa.reset', 'admin.user.identity_prelink', 'federation.trust.revoke', 'federation.pause'];
		expect(accessChanges(all.map(e)).map((x) => x.action)).toEqual(['member.add', 'grant.delete', 'admin.user.disable', 'vault.kind_change', 'policy.set', 'org.member_role', 'admin.user.password', 'auth.mfa.reset', 'admin.user.identity_prelink', 'federation.trust.revoke']);
	});
});

describe('partiesOf: the server uses user_id both ways', () => {
	const [ANA, BIA, TOKEN] = [1, 2, 3].map((n) => `0000000${n}-0000-4000-8000-000000000000`);
	const row = (action: string, userId: string | null, payload: unknown) => partiesOf({ action, userId, payload });
	it('a member, group or organization row keeps who did it there, and the person in the payload', () => {
		for (const action of ['member.add', 'member.role_change', 'member.remove']) {
			expect(row(action, ANA, { member_user_id: BIA }), action).toMatchObject({ subject: BIA, actor: ANA });
		}
		expect(row('group.member_add', ANA, { group_id: TOKEN, user_id: BIA })).toMatchObject({ subject: BIA, actor: ANA });
		expect(row('org.member_role', ANA, { user_id: BIA, old: 'member', new: 'admin' })).toMatchObject({ subject: BIA, actor: ANA });
		expect(row('admin.user.identity_prelink', ANA, { user: BIA, provider: 'x' })).toMatchObject({ subject: BIA, actor: ANA });
	});
	it('the same when it was done in the panel, whose rows say "actor": "admin" as well', () => {
		const panel = { actor: 'admin', token_id: TOKEN };
		expect(row('member.remove', ANA, { ...panel, via: 'admin', role: 'Viewer', member_user_id: BIA })).toEqual({ subject: BIA, actor: ANA, token: null });
		expect(row('group.member_add', ANA, { ...panel, role: 'member', user_id: BIA, group_id: TOKEN })).toEqual({ subject: BIA, actor: ANA, token: null });
		expect(row('grant.create', ANA, { ...panel, role: 'Viewer', subject_id: TOKEN, subject_kind: 'group' })).toEqual({ subject: null, actor: ANA, token: null });
	});
	it('a grant or a policy has nobody it happened to, only who did it', () => {
		expect(row('grant.create', ANA, { subject_kind: 'group', subject_id: TOKEN })).toMatchObject({ subject: null, actor: ANA });
		expect(row('policy.set', ANA, { key: 'registration' })).toMatchObject({ subject: null, actor: ANA });
	});
	it('an admin.* row keeps the target there and names the panel session that acted', () => {
		expect(row('admin.user.disable', BIA, { actor: 'admin', token_id: TOKEN, token_name: 'session', username: 'bia' })).toEqual({ subject: BIA, actor: null, token: TOKEN });
	});
	it('a second factor reset keeps its target there too', () => {
		expect(row('auth.mfa.reset', BIA, { actor: 'admin', token_id: TOKEN, factors: 1 })).toEqual({ subject: BIA, actor: null, token: TOKEN });
	});
	it('a member of another server: the person there is who did it, and the member is a key', () => {
		const key = 'tomas@https://notas.example';
		for (const [action, more] of [['member.add', { role_id: TOKEN }], ['member.role_change', { role_id: TOKEN }], ['member.remove', {}]] as const) {
			const payload = { member_key: key, ...more, federated: true };
			expect(row(action, ANA, payload), action).toEqual({ subject: null, actor: ANA, token: null });
			expect(targetOf({ payload }), action).toBe(key);
		}
	});
	it('joining with an invite is about the person who joined', () => {
		expect(row('member.add', ANA, { role_id: TOKEN, via: 'invite' })).toEqual({ subject: ANA, actor: null, token: null });
	});
	it('a group sync at sign-in is about the person, by the provider', () => {
		const e = { action: 'group.idp_sync', userId: ANA, payload: { provider: 'entra', added: 1, removed: 0 } };
		expect(partiesOf(e)).toEqual({ subject: ANA, actor: null, token: null });
		expect(actorOf(e)).toBe('entra');
	});
	it('a row without a person names the token that did it', () => {
		const retention = { action: 'policy.set', userId: null, payload: { actor: 'admin', token_id: TOKEN, token_name: 'backup', key: 'audit_retention_days', old: 365, new: 180 } };
		expect(partiesOf(retention)).toEqual({ subject: null, actor: null, token: TOKEN });
		expect(actorOf(retention)).toBe('admin · backup');
		const member = { action: 'member.remove', userId: null, payload: { actor: 'admin', token_id: TOKEN, via: 'admin', role: 'Viewer', member_user_id: BIA } };
		expect(partiesOf(member)).toEqual({ subject: BIA, actor: null, token: TOKEN });
		expect(actorOf(member)).toBe('admin · 00000003');
		const sso = { action: 'policy.set', userId: null, payload: { key: 'registration', old: 'open', new: 'closed', admin_token: TOKEN } };
		expect(partiesOf(sso).token).toBe(TOKEN);
		expect(actorOf({ ...sso, userId: ANA })).toBe('');
	});
	it('what a person does to oneself has no second name', () => {
		expect(row('auth.login', ANA, null)).toEqual({ subject: ANA, actor: null, token: null });
		expect(row('member.add', ANA, { via: 'invite' })).toMatchObject({ subject: ANA, actor: null });
		expect(row('member.remove', ANA, { member_user_id: ANA })).toMatchObject({ subject: ANA, actor: null });
	});
});

describe('sentenceOf: the log in sentences', () => {
	const [ANA, BIA, BOOK, GROUP] = [1, 2, 3, 4].map((n) => `0000000${n}-0000-4000-8000-000000000000`);
	const names = { people: { [ANA]: 'Ana Lima', [BIA]: 'Bia Reis' }, books: { [BOOK]: 'Cardápios' }, groups: { [GROUP]: 'Salão' } };
	const row = (action: string, x: Record<string, unknown> = {}) => ({ id: 1, createdAt: '2026-12-01T10:00:00Z', action, userId: null, vaultId: null, ip: null, userAgent: null, payload: {}, subject: null, by: null, credential: null, ...x });
	const say = (action: string, x?: Record<string, unknown>, t = pt) => sentenceText(sentenceOf(row(action, x), names, t));

	it('says who did what to whom, and where', () => {
		const role = { subject: BIA, by: ANA, vaultId: BOOK };
		expect(say('member.role_change', { ...role, payload: { role_new: 'Editor' } })).toBe('Ana Lima trocou o papel de Bia Reis em Cardápios para Editor');
		expect(say('grant.create', { by: ANA, vaultId: BOOK, payload: { subject_kind: 'group', subject_id: GROUP, role: 'Leitor' } })).toBe('Ana Lima deu acesso a Salão em Cardápios, como Leitor');
		expect(say('grant.delete', { by: ANA, vaultId: BOOK, payload: { subject_kind: 'org' } })).toBe('Ana Lima tirou o acesso de toda a organização em Cardápios');
		expect(say('org.member_role', { subject: BIA, by: ANA, payload: { new: 'admin' } })).toBe('Ana Lima mudou o papel de Bia Reis na organização para Admin');
		expect(say('policy.set', { by: ANA, payload: { key: 'password_login', new: 'enabled' } })).toBe('Ana Lima mudou o login por senha para Ligado para todos');
		expect(say('admin.user.server_admin', { subject: BIA, by: ANA, payload: { enabled: false } })).toBe('Ana Lima tirou de Bia Reis a administração do servidor');
	});
	it('leaves out what the server does not say, and never fills it in', () => {
		expect(say('member.role_change', { subject: BIA, by: ANA, vaultId: BOOK, payload: { role_id_new: GROUP } })).toBe('Ana Lima trocou o papel de Bia Reis em Cardápios');
		// The server keeps the new member as the one who acted: who added them is not known.
		expect(say('member.add', { subject: BIA, vaultId: BOOK })).toBe('Bia Reis entrou em Cardápios');
		expect(say('auth.login_failed', { subject: BIA, payload: { reason: 'locked' } })).toBe('Login de Bia Reis recusado');
		expect(say('auth.login_failed', { payload: { username: 'si***' } })).toBe('Login de si*** recusado');
	});
	it('keeps the short id of a name nobody could read, and the kept name of a deleted account without a link', () => {
		expect(say('auth.login', { subject: GROUP })).toBe('pessoa 00000004 entrou');
		const words = sentenceOf(row('admin.user.delete', { subject: GROUP, by: ANA, payload: { username: 'silvio' } }), names);
		expect(sentenceText(words)).toBe('Ana Lima apagou a conta de silvio');
		expect(words.find((w) => w.text === 'silvio')!.href).toBeUndefined();
	});
	it('shows the label of an action without a sentence, and an unknown action as it is', () => {
		expect(say('webhook.create', { by: ANA, vaultId: BOOK })).toBe('Integração (webhook) criada · Cardápios, por Ana Lima');
		expect(say('future.thing')).toBe('future.thing');
	});
	it('fits every sentence of both languages, whatever is known about a row', async () => {
		const en = await loadBundle('en');
		const everything = { subject: BIA, by: ANA, vaultId: BOOK, payload: { group_id: GROUP, role: 'member', role_name: 'x', new: 'open', key: 'registration', provider: 'p', prefix: 'a/', peer_url: 'https://x', target_token_name: 't', subject_kind: 'org', enabled: true } };
		for (const t of [pt, en]) {
			for (const id of Object.keys(t.auditSay.sentences)) {
				const action = id.replace(/\.(on|off)$/, '');
				for (const x of [everything, {}, { subject: BIA }, { by: ANA }]) {
					const text = say(action, x, t);
					expect(text, id).not.toMatch(/[{}[\]|]|undefined/);
					expect(text.trim(), id).toBe(text);
				}
				expect(say(action, everything, t), id).not.toBe(t.auditLabels.actions[action as 'auth.login']);
			}
		}
	});
});
