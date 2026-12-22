// The overview says what needs attention and what changed about access, from what it loads, and nothing when there is nothing.
import { afterEach, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { decodeStatus } from '#lib/admin.ts';
import { status } from '../../test/fake-api.ts';

vi.mock('$app/navigation', () => ({ invalidate: async () => {} }));
vi.mock('$app/forms', () => ({ enhance: () => {} }));
const { default: Page } = await import('./+page.svelte');

let app: Record<string, unknown> | null = null;
afterEach(() => {
	if (app) unmount(app);
	app = null;
	document.body.innerHTML = '';
});
const calm = { users_locked: 0, users_disabled: 1, users: 3, login_failures_24h: 0, pending_migrations: 0, schema_dirty: false, db_latency_ms: 4 };
function render(over: Record<string, unknown>, data: Record<string, unknown> = {}) {
	const s = decodeStatus({ ...status(), ...calm, ...over });
	app = mount(Page, {
		target: document.body,
		props: { data: { status: { ...s, token: { ...s.token, kind: 'session' } }, name: null, changes: [], names: { people: {}, books: {}, groups: {} }, scanned: null, locked: [], fetchedAt: Date.now(), ...data } as never, params: {} as never, form: null as never }
	});
	flushSync();
	return document.body.textContent!.replace(/\s+/g, ' ');
}

it('says so when nothing is pending', () => {
	const text = render({});
	expect(text).toContain('Nada pendente.');
	expect(text).toContain('Nenhuma mudança de acesso registrada.');
	expect(text).toContain('2 pessoas ativas');
	expect(document.querySelector('table')).toBeNull();
});

it('counts what there is, and says the failed sign-ins of the day in words', () => {
	const text = render({ sessions: 1, login_failures_24h: 3 });
	expect(text).toContain('1 sessão');
	expect(text).toContain('3 falhas de login nas últimas 24 h.');
	expect([...document.querySelectorAll('section')].map((s) => document.getElementById(s.getAttribute('aria-labelledby')!)!.textContent)).toEqual(['Pede atenção', 'Servidor', 'Mudanças de acesso']);
	expect(document.querySelector('section section')).toBeNull();
});

it('names each locked account and links to the person', () => {
	const text = render({ users_locked: 3 }, { locked: [{ id: 'u3', name: 'Sílvio Prado', failedLogins: 6 }] });
	expect(text).toContain('A conta de Sílvio Prado está bloqueada depois de 6 senhas erradas');
	expect(text).toContain('Mais 2 contas bloqueadas');
	expect(document.querySelector('tbody a')!.getAttribute('href')).toBe('/usuarios/u3');
});

it('names the person and the book of an access change', () => {
	const row = { id: 9, createdAt: new Date().toISOString(), action: 'member.add', userId: 'u1', vaultId: 'v1', ip: null, userAgent: null, payload: {}, subject: 'u2', by: 'u1', credential: null };
	const text = render({}, { changes: [row], names: { people: { u1: 'Ana Lima', u2: 'Tomás Reis' }, books: { v1: 'Cardápios' }, groups: {} } });
	expect(text).toContain('Ana Lima pôs Tomás Reis em Cardápios');
	expect(document.querySelector('a[href="/usuarios/u2"]')!.textContent).toBe('Tomás Reis');
	// Enter on the row opens what changed: the book.
	expect(document.querySelector('tbody [data-open]')!.getAttribute('href')).toBe('/cofres/v1');
});

it('names the token that changed something when no person did', () => {
	const row = { id: 9, createdAt: new Date().toISOString(), action: 'org.update', userId: null, vaultId: null, ip: null, userAgent: null, payload: { actor: 'admin', token_id: '00000003-0000-4000-8000-000000000000' }, subject: null, by: null };
	expect(render({}, { changes: [{ ...row, credential: 'backup' }] })).toContain('Admin · backup alterou a organização');
	expect(render({}, { changes: [{ ...row, credential: null }] })).toContain('Admin · 00000003 alterou a organização');
});

it('lists two locked accounts with the same name and count', () => {
	const text = render({ users_locked: 2 }, { locked: [{ id: 'a', name: 'Ana Lima (@ana)', failedLogins: 6 }, { id: 'b', name: 'Ana Lima (@ana.l)', failedLogins: 6 }] });
	expect(text).toContain('@ana)');
	expect(text).toContain('@ana.l)');
	const same = render({ users_locked: 2 }, { locked: [{ id: 'a', name: 'Ana', failedLogins: 6 }, { id: 'b', name: 'Ana', failedLogins: 6 }] });
	expect(same.match(/A conta de Ana está/g)!.length).toBeGreaterThanOrEqual(2);
});

it('says how far back it looked when older rows were left unread', () => {
	expect(render({}, { scanned: 300 })).toContain('Nenhuma mudança de acesso nos últimos 300 registros da auditoria.');
});

it('carries the name of the organization', () => {
	render({}, { name: 'Casa Aurora' });
	expect(document.querySelector('h1')!.textContent).toBe('Casa Aurora');
});

it('a new server says what to do first', () => {
	const text = render({ users: 1, users_disabled: 0, vaults: 0 });
	expect(text).toContain('Servidor pronto');
	expect(text).not.toContain('Nada pendente');
	expect(document.querySelector('[data-key="a"]')!.getAttribute('href')).toBe('/usuarios?nova=1');
});

it('unlocks a person from the row, only after the key or the tap asks', () => {
	render({ users_locked: 1 }, { locked: [{ id: 'u3', name: 'Sílvio Prado', failedLogins: 6 }] });
	const b = document.querySelector<HTMLButtonElement>('tbody [data-key="u"]')!;
	expect(b.getAttribute('data-confirm')).toBe('tap');
	expect(new FormData(b.form!).get('user')).toBe('u3');
});

