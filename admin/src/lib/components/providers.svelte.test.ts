// The provider form and the step-up form in jsdom: the secret is never prefilled, says when one is saved, and the page
// keeps its focus and what was typed.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync, mount, tick, unmount } from 'svelte';
import { decodeProvider } from '#lib/providers.ts';
import { pt } from '#lib/i18n/index.ts';

type Submit = (input: { cancel: () => void }) => void | ((o: { result: unknown; update: (o?: unknown) => Promise<void> }) => Promise<void>);
const submits: Submit[] = [];
vi.mock('$app/forms', () => ({
	enhance: (_: HTMLFormElement, fn: Submit) => {
		submits.push(fn);
		return {};
	}
}));

const { default: ProviderFields } = await import('./ProviderFields.svelte');
const { default: ProviderSetup } = await import('./ProviderSetup.svelte');
const { default: StepUpForm } = await import('./StepUpForm.svelte');

const raw = (over: Record<string, unknown> = {}) => ({
	id: '55555555-6666-4777-8888-999999999999', slug: 'microsoft', display_name: 'Microsoft', kind: 'oidc',
	issuer: 'https://login.microsoftonline.com/0f0e0d0c-0b0a-4908-8706-050403020100/v2.0', client_id: 'app-1', client_secret_set: true,
	config: { vendor: 'entra' }, enabled: false, callback_url: 'https://api.example.com/cb', client_secret: 'vazou', ...over
});
const t = pt.providers;
let app: Record<string, unknown> | null = null;
function show(component: unknown, props: Record<string, unknown>) {
	app = mount(component as never, { target: document.body, props: props as never });
	flushSync();
}
afterEach(() => {
	if (app) unmount(app);
	app = null;
	submits.length = 0;
	document.body.innerHTML = '';
});
const input = (name: string) => document.querySelector<HTMLInputElement>(`[name="${name}"]`)!;

describe('ProviderFields', () => {
	it('never prefills the secret, says one is saved and does not require it on an edit', () => {
		show(ProviderFields, { preset: 'microsoft', provider: decodeProvider(raw()), hasOrg: true, invalidField: null });
		expect(input('client_secret').value).toBe('');
		expect(input('client_secret').required).toBe(false);
		expect(document.body.textContent).toContain(t.form.secretSavedHint);
		expect(document.body.innerHTML).not.toContain('vazou');
		expect(input('tenant').value).toBe('0f0e0d0c-0b0a-4908-8706-050403020100');
		expect(document.querySelector('details')!.open).toBe(false);
		expect(input('slug')).toBeNull();
	});
	it('asks only what each kind needs', () => {
		show(ProviderFields, { preset: 'github', provider: null, slug: 'github', hasOrg: false, invalidField: null });
		expect(input('orgs')).not.toBeNull();
		for (const n of ['tenant', 'issuer', 'hosted_domain', 'trust_idp_mfa', 'scopes', 'role']) expect(input(n), n).toBeNull();
		expect(document.activeElement).toBe(input('name'));
	});
	it('shows the role only when accounts are created and there is an organization', () => {
		show(ProviderFields, { preset: 'google', provider: null, slug: 'google', hasOrg: true, invalidField: null });
		expect(input('role')).toBeNull();
		input('jit').click();
		flushSync();
		expect(input('role')).not.toBeNull();
	});
});

describe('ProviderSetup', () => {
	it('hides the test on a server without it, and warns when nobody new could get in', () => {
		show(ProviderSetup, { provider: decodeProvider(raw()), canTest: false, onenable: () => {} });
		expect(document.body.textContent).toContain('https://api.example.com/cb');
		expect(document.body.textContent).not.toContain(t.setup.test);
		expect(document.body.textContent).toContain(t.setup.nobody);
	});
	it('names each check and what to do about a failure', async () => {
		show(ProviderSetup, { provider: decodeProvider(raw()), canTest: true, onenable: () => {} });
		const done = submits[0]({ cancel: () => {} })!;
		await done({ result: { type: 'success', data: { test: { ok: false, checks: [{ id: 'discovery', ok: true, code: null }, { id: 'jwks', ok: false, code: 'no_keys' }] } } }, update: async () => {} });
		flushSync();
		const text = document.querySelector('[role="status"]')!.textContent!;
		expect(text).toContain(t.setup.testBad);
		expect(text).toContain(t.setup.checks.jwks);
		expect(text).toContain(t.setup.codes.no_keys);
	});
});

describe('StepUpForm', () => {
	const children = createRawSnippet(() => ({
		render: () => '<div><input name="tenant" value="digitado"><input name="client_secret" type="password" value="segredo"><details><input name="slug"></details></div>'
	}));
	const failure = (data: Record<string, unknown>) => ({ result: { type: 'failure', data }, update: async () => {} });

	it('asks the password in place, keeps what was typed, then empties the secrets and keeps the focus', async () => {
		show(StepUpForm, { action: '?/save', submitLabel: 'Salvar', label: 'x', children });
		const button = document.querySelector<HTMLButtonElement>('button[type="submit"]')!;
		button.focus();
		const first = submits[0]({ cancel: () => {} })!;
		flushSync();
		// Waiting never disables the focused button (the browser would drop the focus), and a second press is refused.
		expect(button.disabled).toBe(false);
		const cancel = vi.fn();
		submits[0]({ cancel });
		expect(cancel).toHaveBeenCalled();
		await first(failure({ ok: false, message: 'senha?', stepUp: true }));
		await tick();
		await Promise.resolve();
		expect(document.activeElement).toBe(input('stepup_password'));
		expect(input('client_secret').value).toBe('segredo');
		expect(input('tenant').value).toBe('digitado');

		await submits[0]({ cancel: () => {} })!({ result: { type: 'success', data: { ok: true, message: 'ok' } }, update: async () => {} });
		flushSync();
		expect(input('stepup_password')).toBeNull();
		expect(input('client_secret').value).toBe('');
		expect(input('tenant').value).toBe('digitado');
		expect(document.activeElement).toBe(button);
	});
	it('opens the advanced part and goes to the refused field', async () => {
		show(StepUpForm, { action: '?/save', submitLabel: 'Salvar', label: 'x', children });
		await submits[0]({ cancel: () => {} })!(failure({ ok: false, message: 'já existe', field: 'slug' }));
		await tick();
		await Promise.resolve();
		expect(document.querySelector('details')!.open).toBe(true);
		expect(document.activeElement).toBe(input('slug'));
		expect(document.querySelector('[role="alert"]')!.textContent).toBe('já existe');
	});
});
