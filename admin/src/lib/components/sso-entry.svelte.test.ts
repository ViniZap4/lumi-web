// Access requests and "Quem pode entrar" in jsdom, by keyboard: what is said, where the focus goes, what a line sends.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { decodeRequests } from '#lib/access-requests.ts';
import { decodeProvider } from '#lib/providers.ts';
import { pt } from '#lib/i18n/index.ts';

type Submit = (input: { cancel: () => void }) => void | ((o: { result: unknown; update: (o?: unknown) => Promise<void> }) => Promise<void>);
const submits: Submit[] = [];
vi.mock('$app/forms', () => ({ enhance: (form: HTMLFormElement, fn: Submit) => (submits.push(Object.assign(fn, { form })), {}) }));
const { default: Page } = await import('../../routes/(painel)/pedidos/+page.svelte');
const { default: ProviderEntry } = await import('./ProviderEntry.svelte');
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
	this.setAttribute('open', '');
};

const X = '55555555-6666-4777-8888-999999999999';
const G = '66666666-6666-4777-8888-999999999999';
const U = '77777777-6666-4777-8888-999999999999';
const t = pt.requests;
const e = pt.providers.entry;
const request = (over: Record<string, unknown> = {}) => ({
	id: X, provider: { id: G, slug: 'ms', display_name: 'Microsoft', icon: 'microsoft' }, email: 'bia@exemplo.com', email_verified: true, domain: 'exemplo.com', name: 'Bia Souza',
	suggested_username: 'bia.souza', subject_hint: '…9f3a', attempts: 2, first_seen_at: '2026-12-21T10:00:00Z', last_seen_at: '2026-12-22T10:00:00Z', state: 'pending', link: null, candidates: [], ...over
});
let app: Record<string, unknown> | null = null;
function show(component: unknown, props: Record<string, unknown>) {
	app = mount(component as never, { target: document.body, props: props as never });
	flushSync();
}
const list = (items: unknown[], over: Record<string, unknown> = {}) =>
	show(Page, { params: {}, form: null, data: { page: decodeRequests({ items, next_cursor: null, pending_total: items.length }), state: 'pending', provider: null, q: '', providers: [], groups: [{ id: G, name: 'Equipe' }], ...over } });
afterEach(() => {
	if (app) unmount(app);
	app = null;
	submits.length = 0;
	document.body.innerHTML = '';
});
const one = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const text = () => document.body.textContent!.replace(/\s+/g, ' ');
const button = (label: string, root: ParentNode = document) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent!.trim().startsWith(label))!;
const press = (key: string) => {
	document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
	flushSync();
};
const settle = async () => {
	await tick();
	flushSync();
	await tick();
};
const openLine = () => {
	one('[data-open]').focus();
	one('[data-open]').click();
	flushSync();
};

describe('the list of requests', () => {
	it('says who, with an unverified e-mail marked, and texts from the provider as text', () => {
		list([request({ name: '<img src=x onerror=alert(1)>', email_verified: false })]);
		expect(document.querySelector('img')).toBeNull();
		expect(text()).toContain(t.unverified);
		openLine();
		expect(text()).toContain(t.unverifiedNote);
		expect(text()).toContain('termina em 9f3a');
		expect([...document.querySelectorAll('bdi')].map((b) => b.textContent)).toEqual(expect.arrayContaining(['<img src=x onerror=alert(1)>', 'bia@exemplo.com', 'exemplo.com']));
	});
	it.each(['pending', 'linking', 'blocked'] as const)('empty: %s', (state) => {
		list([], { state });
		expect(text()).toContain(t.empty[state]);
	});
	it('empty by the search, and a server without requests', () => {
		list([], { q: 'zz' });
		expect(text()).toContain(t.empty.search);
		unmount(app!);
		list([], { page: null });
		expect(text()).toContain(t.unavailable.title);
		expect(one('#request-search')).toBeNull();
	});
	it('a link that waits says for whom, and offers no decision', () => {
		list([request({ state: 'linking', link: { user: { id: U, username: 'bia' }, expires_at: '2026-12-29T10:00:00Z' } })], { state: 'linking' });
		expect(text()).toContain('esperando a confirmação de bia');
		openLine();
		for (const label of Object.values(t.do)) if (label !== t.do.close) expect(button(label), label).toBeUndefined();
	});
	it('creates: the name comes suggested and with the focus; Esc goes back a step at a time', async () => {
		list([request()]);
		openLine();
		button(t.do.create, one('[data-part]')).click();
		await settle();
		const name = one<HTMLInputElement>('#request-username');
		expect([name.value, document.activeElement === name]).toEqual(['bia.souza', true]);
		expect(one<HTMLInputElement>('[name="suggested"]').value).toBe('bia.souza');
		press('Escape');
		expect(document.querySelector('#request-username')).toBeNull();
		expect(document.activeElement).toBe(one('[data-open]'));
	});
	it('links: a candidate first, and says before and after that the person has to confirm', async () => {
		list([request({ candidates: [{ id: U, username: 'bia', display_name: 'Bia' }] })]);
		openLine();
		button(t.do.link, one('[data-part]')).click();
		await settle();
		expect(document.activeElement).toBe(one(`input[value="${U}"]`));
		expect(text()).toContain('bia precisa confirmar em 7 dias');
		press('j');
		expect(one<HTMLInputElement>('input[value="other"]').checked).toBe(true);
		press('k');
		const after = submits.find((s) => (s as unknown as { form: HTMLFormElement }).form.getAttribute('action') === '?/link')!({ cancel: () => {} });
		await (after as (o: unknown) => Promise<void>)({ result: { type: 'success', status: 200, data: { ok: true, message: '', linked: { username: 'bia', expiresAt: '2026-12-29T10:00:00Z' } } }, update: async () => {} });
		await settle();
		expect(one('[data-testid="linked"]').textContent).toContain('bia precisa confirmar até');
	});
});

describe('who can get in', () => {
	const provider = (items: unknown[], over: Record<string, unknown> = {}, unmatched = 'ask') => {
		const p = decodeProvider({ id: X, slug: 'ms', display_name: 'Microsoft', kind: 'oidc', issuer: 'https://idp.example', client_id: 'c', client_secret_set: true, config: { vendor: 'entra', jit: true }, enabled: true, icon: 'microsoft', access_requests: true, rules: { unmatched, items }, ...over });
		show(ProviderEntry, { provider: p, rules: p.rules, groups: [{ id: G, name: 'Equipe' }] });
	};
	const now = () => one('[data-testid="entry-now"]').textContent;
	const rule = (domain: string, action: string, group_ids: string[] = []) => ({ id: G, domain, action, group_ids });

	it('without rules, the account on first sign-in decides, and "outros domínios" is not there', () => {
		provider([]);
		expect(now()).toContain(e.now.jitAll);
		expect(button(e.others)).toBeUndefined();
		expect(text()).toContain(e.first);
	});
	it('with rules, says what each does, and that asking is of no use with requests off', () => {
		provider([rule('exemplo.com', 'create', [G]), rule('outra.example', 'ask'), rule('ruim.example', 'block')], { access_requests: false });
		expect(now()).toContain('exemplo.com: a conta é criada');
		expect(now()).toContain('outra.example: não entra, e nada fica guardado');
		expect(now()).toContain('ruim.example: não entra.');
		expect(now()).toContain(e.now.othersAskOff);
		expect(text()).toContain('Equipe');
		expect(button(e.others)).toBeDefined();
	});
	it('a line opens on its result, moves with j and k, and Esc gives the keys back', async () => {
		provider([rule('exemplo.com', 'ask')]);
		const line = button('exemplo.com');
		line.focus();
		line.click();
		await settle();
		expect(document.activeElement).toBe(one('input[type="radio"][value="ask"]'));
		expect(document.querySelector('[data-part] [name="group"]')).toBeNull();
		press('k');
		expect(one('[data-part] [name="group"]')).not.toBeNull();
		press('Escape');
		expect(document.querySelector('[data-part]')).toBeNull();
		expect(document.activeElement).toBe(line);
	});
	it('warns about public mail before a rule that creates accounts', () => {
		provider([]);
		const domain = one<HTMLInputElement>('[name="domain"]');
		domain.value = 'Gmail.com';
		domain.dispatchEvent(new Event('input', { bubbles: true }));
		const select = one<HTMLSelectElement>('select[name="action"]');
		select.value = 'create';
		select.dispatchEvent(new Event('change', { bubbles: true }));
		flushSync();
		expect(text()).toContain('gmail.com é um e-mail público');
	});
});
