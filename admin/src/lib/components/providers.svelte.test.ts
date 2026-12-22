// The provider form and the step-up form in jsdom: the secret is never prefilled, says when one is saved, and the page
// keeps its focus and what was typed.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync, mount, tick, unmount } from 'svelte';
import { decodeProvider, decodeTest } from '#lib/providers.ts';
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
const { default: ConfirmDialog } = await import('./ConfirmDialog.svelte');
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
	this.setAttribute('open', '');
};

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
	it('says a secret is saved, and shows neither it nor a field for it', () => {
		show(ProviderFields, { preset: 'microsoft', provider: decodeProvider(raw()), hasOrg: true, invalidField: null });
		expect(input('client_secret')).toBeNull();
		expect(document.body.textContent).toContain(t.form.secretSaved);
		expect(document.body.innerHTML).not.toContain('vazou');
		expect(input('tenant').value).toBe('0f0e0d0c-0b0a-4908-8706-050403020100');
		expect(document.querySelector('details')!.open).toBe(false);
		expect(input('slug')).toBeNull();
	});
	const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === label)!;
	const unfilled = (el: HTMLInputElement) => {
		expect(el.type).toBe('password');
		expect(el.getAttribute('autocomplete')).toBe('new-password');
		for (const a of ['data-1p-ignore', 'data-lpignore', 'data-bwignore', 'data-form-type']) expect(el.hasAttribute(a), a).toBe(true);
	};
	it('the secret field appears only after "Trocar segredo", empty and closed to password managers, and can be put away', async () => {
		show(ProviderFields, { preset: 'microsoft', provider: decodeProvider(raw()), hasOrg: true, invalidField: null });
		button(t.form.secretChange).click();
		await tick();
		await tick();
		expect(input('client_secret').value).toBe('');
		expect(input('client_secret').required).toBe(true);
		unfilled(input('client_secret'));
		expect(document.activeElement).toBe(input('client_secret'));
		button(t.form.secretKeep).click();
		await tick();
		await tick();
		expect(input('client_secret')).toBeNull();
		expect(document.activeElement).toBe(button(t.form.secretChange));
	});
	it('asks for the secret right away when there is none, or the saved one cannot be read', () => {
		show(ProviderFields, { preset: 'microsoft', provider: null, slug: 'microsoft', hasOrg: true, invalidField: null });
		unfilled(input('client_secret'));
		unmount(app!);
		document.body.innerHTML = '';
		show(ProviderFields, { preset: 'microsoft', provider: decodeProvider(raw({ status: 'secret_unavailable' })), hasOrg: true, invalidField: null });
		expect(input('client_secret')).not.toBeNull();
	});
	it('warns while a public e-mail domain is typed', () => {
		show(ProviderFields, { preset: 'oidc', provider: null, slug: 'oidc', hasOrg: false, invalidField: null });
		const status = () => document.querySelector('[role="status"]')!.textContent;
		expect(status()).toBe('');
		input('domains').value = 'exemplo.com, @Gmail.com';
		input('domains').dispatchEvent(new Event('input', { bubbles: true }));
		flushSync();
		expect(status()).toContain('gmail.com é um e-mail público');
		expect(status()).not.toContain('exemplo.com');
	});
	it('shows a restriction of another vendor that the form has no field for', () => {
		const issuer = 'https://sso.exemplo.com/realms/a';
		show(ProviderFields, { preset: 'oidc', provider: decodeProvider(raw({ issuer, config: { vendor: 'entra', allowed_tenants: ['0f0e0d0c-0b0a-4908-8706-050403020100'] } })), hasOrg: false, invalidField: null });
		expect(document.querySelector('.kept')!.textContent).toContain('0f0e0d0c-0b0a-4908-8706-050403020100');
		expect(input('drop_restrictions').checked).toBe(false);
	});
	it('starting values are defaults, so a re-render never writes over what was typed', () => {
		show(ProviderFields, { preset: 'microsoft', provider: decodeProvider(raw({ config: { vendor: 'entra', trust_idp_mfa: true } })), hasOrg: true, invalidField: null });
		expect(input('tenant').defaultValue).toBe('0f0e0d0c-0b0a-4908-8706-050403020100');
		expect(input('client_id').defaultValue).toBe('app-1');
		expect(input('trust_idp_mfa').defaultChecked).toBe(true);
	});
	it('says that guests of the directory get in too', () => {
		expect(t.form.tenantHint).toContain('convidados');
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

	const tested = async (checks: unknown[], ok: boolean, over = {}) => {
		show(ProviderSetup, { provider: decodeProvider(raw(over)), canTest: true, onenable: () => {} });
		const done = submits[0]({ cancel: () => {} })!;
		await done({ result: { type: 'success', data: { test: decodeTest({ ok, checks }) } }, update: async () => {} });
		flushSync();
		return [...document.querySelectorAll('[role="status"] li')].map((li) => li.textContent!.replace(/\s+/g, ' ').trim());
	};
	it('checks after the first failure read "not checked", never as passed; a redirect is explained', async () => {
		const rows = await tested([{ id: 'discovery', ok: false, code: 'unreachable' }], false);
		expect(rows).toHaveLength(3);
		expect(rows[0]).toContain(t.setup.fail);
		expect(rows[0]).toContain('redirecionou');
		for (const [n, id] of [[1, 'issuer'], [2, 'jwks']] as const) {
			expect(rows[n]).toContain(t.setup.checks[id]);
			expect(rows[n]).toContain(t.setup.skipped);
			expect(rows[n]).not.toContain(t.setup.pass);
		}
	});
	it('GitHub has one check and nothing pending, passed or failed', async () => {
		expect(await tested([{ id: 'discovery', ok: true, code: null }], true, { kind: 'github' })).toHaveLength(1);
		unmount(app!);
		submits.length = 0;
		document.body.innerHTML = '';
		expect(await tested([{ id: 'discovery', ok: false, code: 'unreachable' }], false, { kind: 'github' })).toHaveLength(1);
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
	it('keeps what is typed off the page\'s keys: letters run nothing while it waits, and the password has the focus from then on', async () => {
		show(StepUpForm, { action: '?/save', submitLabel: 'Salvar', label: 'x', children });
		const button = document.querySelector<HTMLButtonElement>('button[type="submit"]')!;
		const type = (key: string) => {
			const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
			document.activeElement!.dispatchEvent(e);
			return e.defaultPrevented;
		};
		button.focus();
		expect(type('d')).toBe(false);
		const first = submits[0]({ cancel: () => {} })!;
		flushSync();
		expect(['d', 'y', ' ', 'Dead', 'Tab'].map(type)).toEqual([true, true, true, true, false]);
		await first(failure({ ok: false, message: 'senha?', stepUp: true }));
		await tick();
		input('stepup_password').value = 'minha-senha';
		input('stepup_password').dispatchEvent(new Event('input', { bubbles: true }));
		button.focus();
		const second = submits[0]({ cancel: () => {} })!;
		expect(document.activeElement).toBe(input('stepup_password'));
		button.focus();
		await second(failure({ ok: false, message: 'o servidor falhou' }));
		await tick();
		expect(document.activeElement).toBe(input('stepup_password'));
		expect(input('stepup_password').value).toBe('minha-senha');
	});
	it('a change refused after the password was accepted takes the password away, and what is typed next stays in the form', async () => {
		for (const field of ['tenant', undefined]) {
			show(StepUpForm, { action: '?/save', submitLabel: 'Salvar', label: 'x', children });
			const send = () => submits.at(-1)!({ cancel: () => {} })!;
			await send()(failure({ ok: false, message: 'senha?', stepUp: true, stepUpCode: true }));
			await tick();
			input('stepup_password').focus();
			await send()(failure({ ok: false, message: 'recusado', passed: true, field }));
			await tick();
			await tick();
			expect([input('stepup_password'), input('stepup_code')]).toEqual([null, null]);
			expect(document.querySelector('.error')!.textContent).toBe('recusado');
			expect(document.activeElement).toBe(field ? input(field) : document.querySelector('button[type="submit"]'));
			unmount(app!);
			app = null;
			document.body.innerHTML = '';
		}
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

it('a dialog that waits for an answer does not take a letter for one', () => {
	show(ConfirmDialog, { open: true, title: 'x', action: '?/x', confirmLabel: 'Ok', danger: true });
	const dialog = document.querySelector('dialog')!;
	submits[0]({ cancel: () => {} });
	flushSync();
	const cancel = dialog.querySelector<HTMLButtonElement>('button[type=button]')!;
	for (const key of ['n', 'y']) cancel.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
	flushSync();
	expect(dialog.hasAttribute('open')).toBe(true);
	expect(submits).toHaveLength(1);
});

describe('ConfirmDialog, refused after the password was accepted', () => {
	const failure = (data: Record<string, unknown>) => ({ result: { type: 'failure', data }, update: async () => {} });
	const fields = createRawSnippet(() => ({ render: () => '<div><input type="hidden" name="id"><input name="name"><input name="slug"></div>' }));
	it.each([
		['the refused field', fields, 'slug', () => input('slug')],
		['the first field', fields, undefined, () => input('name')],
		['the button', undefined, undefined, () => document.querySelector('button[type="submit"]')]
	] as const)('the password and the code go, and the focus goes to %s', async (_, children, field, target) => {
		show(ConfirmDialog, { open: true, title: 'x', action: '?/x', confirmLabel: 'Ok', children });
		const send = () => submits.at(-1)!({ cancel: () => {} })!;
		await send()(failure({ ok: false, message: 'senha?', stepUp: true, stepUpCode: true }));
		await tick();
		input('stepup_code').focus();
		expect(document.activeElement).toBe(input('stepup_code'));
		await send()(failure({ ok: false, message: 'recusado', passed: true, field }));
		await tick();
		await tick();
		expect([input('stepup_password'), input('stepup_code')]).toEqual([null, null]);
		expect(document.querySelector('.error')!.textContent).toBe('recusado');
		expect(document.activeElement).toBe(target());
	});
});
