// The /politicas page (SPEC-ADMIN §3.9): the account creation row and its source, the exposure named before opening,
// and only rows the server really has.
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import Page from './+page.svelte';
import { decodePolicies } from '#lib/enterprise.ts';

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
	this.setAttribute('open', '');
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
	this.removeAttribute('open');
	this.dispatchEvent(new Event('close'));
};

const OLD = { password_login: 'enabled', sso_session_ttl: '12h0m0s' };
const EXPOSURE = 'Qualquer pessoa que alcance o endereço deste servidor vai poder criar uma conta';

let app: Record<string, unknown> | null = null;
afterEach(() => {
	if (app) unmount(app);
	app = null;
	document.body.innerHTML = '';
});

function render(raw: Record<string, unknown> | null) {
	const data = { policies: raw && decodePolicies(raw), org: null };
	app = mount(Page, { target: document.body, props: { data: data as never, params: {} as never, form: null as never } });
	flushSync();
	return [...document.querySelectorAll('tbody tr')];
}
function choose(row: Element, value: string) {
	row.querySelector('button')!.click();
	flushSync();
	const dialog = document.querySelector('dialog')!;
	const select = dialog.querySelector('select')!;
	select.value = value;
	select.dispatchEvent(new Event('change', { bubbles: true }));
	flushSync();
	return { dialog, submit: dialog.querySelector<HTMLButtonElement>('button[type=submit]')! };
}

describe('/politicas page', () => {
	it('puts account creation first, with its value and where it comes from', () => {
		const rows = render({ ...OLD, registration: 'invite-only', registration_source: 'env' });
		expect(rows).toHaveLength(3);
		expect(rows[0].textContent).toContain('Criação de contas');
		expect(rows[0].textContent).toContain('Só por convite');
		expect(rows[0].textContent).toContain('Da configuração do servidor');
	});

	it('names the panel as the source', () => {
		const rows = render({ ...OLD, registration: 'open', registration_source: 'panel' });
		expect(rows[0].textContent).toContain('Aberta');
		expect(rows[0].textContent).toContain('Qualquer pessoa com o endereço pode criar conta');
		expect(rows[0].textContent).toContain('Definido no painel');
		expect(rows[0].querySelector('.warn')!.textContent).toContain('Aberta');
		expect(rows[1].querySelector('.warn')).toBeNull();
	});

	it('an older server: no account creation row, and never a second-factor row', () => {
		const rows = render(OLD);
		expect(rows.map((r) => r.querySelector('td')!.firstChild!.textContent)).toEqual(['Login por senha', 'Duração das sessões de SSO']);
		expect(document.body.textContent).not.toContain('MFA');
	});

	it('opening names the exposure before it can be confirmed', () => {
		const rows = render({ ...OLD, registration: 'invite-only', registration_source: 'env' });
		rows[0].querySelector('button')!.click();
		flushSync();
		const before = document.querySelector('dialog')!;
		expect(before.textContent).not.toContain(EXPOSURE);
		expect(before.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
		const { dialog, submit } = choose(rows[0], 'open');
		expect(dialog.getAttribute('role')).toBe('alertdialog');
		expect(dialog.textContent).toContain(EXPOSURE);
		expect(submit.disabled).toBe(false);
		expect(submit.textContent?.trim()).toBe('Abrir a criação de contas');
		expect(dialog.querySelector<HTMLInputElement>('input[name=key]')!.value).toBe('registration');
	});

	it('closing is a plain save', () => {
		const rows = render({ ...OLD, registration: 'open', registration_source: 'panel' });
		const { dialog, submit } = choose(rows[0], 'invite-only');
		expect(dialog.getAttribute('role')).toBe('dialog');
		expect(dialog.textContent).not.toContain(EXPOSURE);
		expect(submit.textContent?.trim()).toBe('Salvar');
	});

	it('shows the notice when the server has no policies', () => {
		expect(render(null)).toHaveLength(0);
		expect(document.body.textContent).toContain('ainda não tem políticas editáveis');
	});
});
