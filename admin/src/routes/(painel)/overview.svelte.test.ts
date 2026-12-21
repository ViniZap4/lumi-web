// The overview says what needs attention and what changed about access, from what it loads, and nothing when there is nothing.
import { afterEach, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { decodeStatus } from '#lib/admin.ts';
import { status } from '../../test/fake-api.ts';

vi.mock('$app/navigation', () => ({ invalidate: async () => {} }));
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
		props: { data: { status: { ...s, token: { ...s.token, kind: 'session' } }, changes: [], people: [], books: [], locked: [], fetchedAt: Date.now(), ...data } as never, params: {} as never, form: null as never }
	});
	flushSync();
	return document.body.textContent!.replace(/\s+/g, ' ');
}

it('says so when nothing is pending', () => {
	const text = render({});
	expect(text).toContain('Nada pendente.');
	expect(text).toContain('Nenhuma mudança recente.');
	expect(text).toContain('2 pessoas ativas');
	expect(document.querySelector('table')).toBeNull();
});

it('names each locked account and links to the person', () => {
	const text = render({ users_locked: 3 }, { locked: [{ id: 'u3', name: 'Sílvio Prado', failedLogins: 6 }] });
	expect(text).toContain('A conta de Sílvio Prado está bloqueada depois de 6 senhas erradas');
	expect(text).toContain('Mais 2 contas bloqueadas');
	expect(document.querySelector('tbody a')!.getAttribute('href')).toBe('/usuarios/u3');
});

it('names the person and the book of an access change', () => {
	const row = { id: 9, createdAt: new Date().toISOString(), action: 'member.add', userId: 'u2', vaultId: 'v1', ip: null, userAgent: null, payload: {} };
	const text = render({}, { changes: [row], people: [['u2', 'Tomás Reis']], books: [['v1', 'Cardápios']] });
	expect(text).toContain('Membro adicionado Cardápios Tomás Reis');
});
