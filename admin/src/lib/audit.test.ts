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

describe('accessChanges over every action the server writes', () => {
	const e = (action: string) => ({ id: 1, createdAt: '', action, userId: null, vaultId: null, ip: null, userAgent: null, payload: {} });
	const ACCESS = `
		member.add member.invite member.remove member.role_change grant.create grant.delete grant.update role.create role.delete role.update
		group.create group.delete group.idp_sync group.member_add group.member_remove group.member_role group.reparent group.self_join group.update
		org.create org.delete org.member_role org.self_add org.update idp.create idp.delete idp.mapping.create idp.mapping.delete idp.update policy.set
		invite.accept invite.create invite.revoke folder.rule.create folder.rule.delete folder.rule.update
		exchange_client.create exchange_client.delete exchange_client.disable exchange_client.enable exchange_client.key_add exchange_client.key_remove exchange_client.update
		agent_token.create agent_token.revoke calendar_token.create calendar_token.revoke publish.disable publish.enable
		federation.invite federation.accept federation.revoke federation.files_set federation.trust.approve federation.trust.expire federation.trust.key_refused federation.trust.repin federation.trust.revoke federation.trust.rotate federation.trust.update
		auth.register auth.sso.provision auth.sso.link auth.sso.unlink auth.mfa.reset auth.mfa.remove
		admin.user.create admin.user.delete admin.user.disable admin.user.enable admin.user.identity_prelink admin.user.password admin.user.server_admin admin.user.unlock ai_policy.set
		admin.token.create admin.token.revoke admin.vault.delete admin.invite.revoke admin.federation.pause admin.federation.resume admin.federation.revoke
		sso.request.approve sso.request.link sso.request.block sso.request.unblock sso.request.delete
		vault.transfer vault.owner_auto_transfer vault.kind_change vault.read_only
	`.trim().split(/\s+/);
	const OTHER = `
		access_history.prune admin.access.history admin.audit.export admin.login_failed admin.mirror.resync admin.session.create admin.session.logout admin.session.revoke admin.user.logout
		ai_consent.delete ai_consent.erase ai_consent.set ai.confirm.approve ai.confirm.deny ai.confirm.request audit.prune
		auth.device_link_failed auth.device_link_issue auth.device_link_redeem auth.device.approve auth.device.code auth.device.deny auth.device.token
		auth.exchange.client_throttled auth.exchange.failed auth.exchange.sessions_ended auth.exchange.success auth.login auth.login_failed auth.logout auth.logout_device
		auth.mfa.enrol auth.mfa.recovery_regenerate auth.mfa.verify_failed auth.password_change auth.sso.login auth.sso.login_failed auth.step_up
		book_settings.set changeset.revert comment.pseudonymise consent.accept consent.update events.log
		federation.erasure_lagging federation.file_quota federation.file_rejected federation.mirror_divergent federation.mirror_violation federation.peer_denied federation.unlinked
		file.delete file.put folder.rename import.batch mirror.integrity mirror.local_write_blocked mirror.promote mirror.purged
		note.create note.delete note.edit note.meta note.move note.op secrets.rotate user.delete user.export_request user.update vault.copy vault.create vault.delete vault.update
		webhook.admin.delete webhook.admin.disable webhook.admin.pause webhook.admin.resume webhook.create webhook.delete webhook.disable webhook.redrive webhook.rotate webhook.test webhook.update
	`.trim().split(/\s+/);
	it.each(ACCESS)('%s changes who gets in or what they may do', async (action) => {
		expect(accessChanges([e(action)])).toHaveLength(1);
		const en = await loadBundle('en');
		expect(pt.auditLabels.actions).toHaveProperty([action]);
		expect(en.auditLabels.actions).toHaveProperty([action]);
	});
	it.each(OTHER)('%s does not', (action) => expect(accessChanges([e(action)])).toHaveLength(0));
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
		expect(say('auth.login_failed', { subject: BIA, payload: { reason: 'locked' } })).toBe('Login de Bia Reis recusado');
		expect(say('auth.login_failed', { payload: { username: 'si***' } })).toBe('Login de si*** recusado');
	});
	it('keeps the short id of a name nobody could read, and the kept name of a deleted account without a link', () => {
		expect(say('auth.login', { subject: GROUP })).toBe('pessoa 00000004 entrou');
		const words = sentenceOf(row('admin.user.delete', { subject: GROUP, by: ANA, payload: { username: 'silvio' } }), names);
		expect(sentenceText(words)).toBe('Ana Lima iniciou a exclusão da conta de silvio');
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
				const action = id.replace(/\.(on|off|self|unknown|declined|raised|kept)$/, '');
				for (const x of [everything, {}, { subject: BIA }, { by: ANA }]) {
					const text = say(action, x, t);
					expect(text, id).not.toMatch(/[{}[\]|]|undefined/);
					expect(text.trim(), id).toBe(text);
				}
				expect(say(action, everything, t), id).not.toBe(t.auditLabels.actions[action as 'auth.login']);
			}
		}
	});
	it('an unlinked login says who unlinked it: the admin, or the person', async () => {
		const en = await loadBundle('en');
		const payload = { user: BIA, identity: GROUP, admin_token: GROUP };
		const who = partiesOf({ action: 'auth.sso.unlink', userId: ANA, payload });
		expect(who).toMatchObject({ subject: BIA, actor: ANA });
		const admin = { userId: ANA, subject: BIA, by: ANA, payload };
		expect(say('auth.sso.unlink', admin)).toBe('Ana Lima desligou um login externo de Bia Reis');
		expect(say('auth.sso.unlink', admin, en)).toBe('Ana Lima unlinked an external login of Bia Reis');
		const own = { userId: BIA, subject: BIA, payload: {} };
		expect(say('auth.sso.unlink', own)).toBe('Bia Reis desligou um login externo');
		expect(say('auth.sso.unlink', own, en)).toBe('Bia Reis unlinked an external login');
	});
	it('a removal says "left" only when the person did it, also after the remover was erased', async () => {
		const en = await loadBundle('en');
		const at = { vaultId: BOOK, payload: { group_id: GROUP } };
		const cases = [
			['member.remove', { userId: BIA, subject: BIA }, 'Bia Reis saiu de Cardápios', 'Bia Reis left Cardápios'],
			['member.remove', { userId: null, subject: BIA }, 'Tiraram Bia Reis de Cardápios', 'Bia Reis was removed from Cardápios'],
			['member.remove', { userId: ANA, by: ANA, subject: BIA }, 'Ana Lima tirou Bia Reis de Cardápios', 'Ana Lima removed Bia Reis from Cardápios'],
			// Both accounts are gone: it could have been either.
			['member.remove', { userId: null, subject: GROUP }, 'pessoa 00000004 deixou de fazer parte de Cardápios', 'person 00000004 is no longer in Cardápios'],
			['group.member_remove', { userId: BIA, subject: BIA }, 'Bia Reis saiu do grupo Salão', 'Bia Reis left the group Salão'],
			['group.member_remove', { userId: null, subject: BIA }, 'Tiraram Bia Reis do grupo Salão', 'Bia Reis was removed from the group Salão']
		] as const;
		for (const [action, x, br, us] of cases) {
			expect(say(action, { ...at, ...x })).toBe(br);
			expect(say(action, { ...at, ...x }, en)).toBe(us);
		}
	});
	it('someone added says "joined" only for the person\'s own act or an invite, also after the adder was erased', async () => {
		const en = await loadBundle('en');
		const group = { payload: { group_id: GROUP, user_id: BIA, role: 'member' } };
		const cases = [
			['member.add', { userId: BIA, subject: BIA, payload: { via: 'invite' } }, 'Bia Reis entrou em Cardápios', 'Bia Reis joined Cardápios'],
			['member.add', { userId: null, subject: BIA, payload: { via: 'invite' } }, 'Bia Reis entrou em Cardápios', 'Bia Reis joined Cardápios'],
			['member.add', { userId: null, subject: BIA, payload: { via: 'admin', role: 'Editor' } }, 'Bia Reis passou a fazer parte de Cardápios, como Editor', 'Bia Reis became a member of Cardápios, as Editor'],
			['member.add', { userId: ANA, by: ANA, subject: BIA }, 'Ana Lima pôs Bia Reis em Cardápios', 'Ana Lima added Bia Reis to Cardápios'],
			['group.member_add', { userId: BIA, subject: BIA, ...group }, 'Bia Reis entrou no grupo Salão, como Membro', 'Bia Reis joined the group Salão, as Member'],
			['group.member_add', { userId: null, subject: BIA, ...group }, 'Bia Reis passou a fazer parte do grupo Salão, como Membro', 'Bia Reis became a member of the group Salão, as Member']
		] as const;
		for (const [action, x, br, us] of cases) {
			expect(say(action, { vaultId: BOOK, ...x })).toBe(br);
			expect(say(action, { vaultId: BOOK, ...x }, en)).toBe(us);
		}
	});
	it('says what the payload adds: declined, raised, file kept, deletion only started', async () => {
		const en = await loadBundle('en');
		const ana = { userId: ANA, by: ANA, vaultId: BOOK };
		const raise = { group_id: GROUP, role: 'owner', old_role: 'member' };
		const cases = [
			['invite.revoke', { ...ana, payload: { declined: true } }, 'Ana Lima recusou o convite para Cardápios', 'Ana Lima declined the invite to Cardápios'],
			['invite.revoke', { vaultId: BOOK, payload: { declined: true } }, 'Convite para Cardápios recusado', 'Invite to Cardápios declined'],
			['invite.revoke', { ...ana, payload: {} }, 'Ana Lima revogou um convite para Cardápios', 'Ana Lima revoked an invite to Cardápios'],
			['group.self_join', { userId: ANA, by: ANA, payload: raise }, 'Ana Lima subiu o próprio papel no grupo Salão, de Membro para Dono', 'Ana Lima raised their own role in the group Salão, from Member to Owner'],
			['group.self_join', { payload: raise }, 'Alguém subiu o próprio papel no grupo Salão, de Membro para Dono', 'Someone raised their own role in the group Salão, from Member to Owner'],
			['group.self_join', { userId: ANA, by: ANA, payload: { ...raise, old_role: '' } }, 'Ana Lima entrou no grupo Salão', 'Ana Lima joined the group Salão'],
			['note.delete', { ...ana, payload: { fs_error: 'x' } }, 'Ana Lima apagou uma nota em Cardápios, mas o arquivo ainda está no disco', 'Ana Lima deleted a note in Cardápios, but the file is still on disk'],
			['note.delete', { vaultId: BOOK, payload: { fs_error: 'x' } }, 'Uma nota foi apagada em Cardápios, mas o arquivo ainda está no disco', 'A note was deleted in Cardápios, but the file is still on disk'],
			['note.delete', { ...ana, payload: {} }, 'Ana Lima apagou uma nota em Cardápios', 'Ana Lima deleted a note in Cardápios'],
			['user.delete', { userId: BIA, subject: BIA }, 'Exclusão da conta de Bia Reis iniciada', 'Deletion of the account of Bia Reis started'],
			['user.delete', {}, 'Exclusão de uma conta iniciada', 'Deletion of an account started']
		] as const;
		for (const [action, x, br, us] of cases) {
			expect(say(action, x)).toBe(br);
			expect(say(action, x, en)).toBe(us);
		}
	});
	it('an action logged before it runs says it was started, in the sentence and in the label', async () => {
		const en = await loadBundle('en');
		const at = { by: ANA, vaultId: BOOK, payload: { peer_url: 'https://notas.example' } };
		const cases = [
			['admin.user.delete', { by: ANA, subject: BIA }, 'Ana Lima iniciou a exclusão da conta de Bia Reis', 'Ana Lima started deleting the account of Bia Reis'],
			['admin.vault.delete', at, 'Ana Lima iniciou a exclusão de Cardápios', 'Ana Lima started deleting Cardápios'],
			['admin.federation.revoke', at, 'Ana Lima iniciou a revogação da federação de Cardápios com https://notas.example', 'Ana Lima started revoking the federation of Cardápios with https://notas.example'],
			['admin.federation.pause', at, 'Ana Lima iniciou a pausa da federação de Cardápios com https://notas.example', 'Ana Lima started pausing the federation of Cardápios with https://notas.example'],
			['admin.federation.resume', at, 'Ana Lima iniciou a retomada da federação de Cardápios com https://notas.example', 'Ana Lima started resuming the federation of Cardápios with https://notas.example'],
			['admin.mirror.resync', at, 'Ana Lima iniciou uma ressincronização do espelho Cardápios com https://notas.example', 'Ana Lima started a resync of the mirror Cardápios with https://notas.example']
		] as const;
		for (const [action, x, br, us] of cases) {
			expect(say(action, x)).toBe(br);
			expect(say(action, x, en)).toBe(us);
			expect(pt.auditLabels.actions[action]).toContain('iniciada');
			expect(en.auditLabels.actions[action]).toContain('started');
		}
	});
	it('the name of an erased person, redacted by the server, is nobody\'s name', async () => {
		const en = await loadBundle('en');
		const payload = { username: '<redacted>' };
		expect(say('admin.user.delete', { by: ANA, payload })).toBe('Ana Lima iniciou a exclusão de uma conta');
		expect(say('admin.user.delete', { by: ANA, payload }, en)).toBe('Ana Lima started deleting an account');
		expect(say('admin.login_failed', { payload })).toBe('Login recusado no painel');
		expect(targetOf({ payload })).toBe('');
		for (const t of [pt, en]) for (const action of Object.keys(t.auditLabels.actions)) expect(say(action, { payload }, t), action).not.toContain('redacted');
	});
	it('a name with an "@" in it, however written, shows the real @username too', () => {
		for (const at of ['@', '\uff20', '\ufe6b']) {
			const fake = { ...names, people: { [BIA]: `Ana Lima (${at}ana)` }, handles: { [BIA]: 'golpe' }, alike: [] };
			expect(sentenceText(sentenceOf(row('auth.login', { userId: BIA, subject: BIA }), fake))).toBe(`Ana Lima (${at}ana) (@golpe) entrou`);
		}
	});
	it('two people who read the same carry their @username, and every person carries it as the title', async () => {
		const twins = { ...names, people: { [ANA]: 'Ana Lima', [BIA]: 'Ana Lima' }, handles: { [ANA]: 'ana', [BIA]: 'golpe' }, alike: [ANA, BIA] };
		const e = row('member.remove', { userId: ANA, by: ANA, subject: BIA, vaultId: BOOK });
		expect(sentenceText(sentenceOf(e, twins))).toBe('Ana Lima (@ana) tirou Ana Lima (@golpe) de Cardápios');
		expect(sentenceText(sentenceOf(e, twins, await loadBundle('en')))).toBe('Ana Lima (@ana) removed Ana Lima (@golpe) from Cardápios');
		const words = sentenceOf(e, { ...names, handles: { [ANA]: 'ana', [BIA]: 'bia' } });
		expect(sentenceText(words)).toBe('Ana Lima tirou Bia Reis de Cardápios');
		expect(words.filter((w) => w.title).map((w) => w.title)).toEqual(['@ana', '@bia']);
	});
});
