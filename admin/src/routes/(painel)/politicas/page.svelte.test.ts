// The /politicas page (SPEC-ADMIN §3.9): the account creation row and its source, the exposure named before opening,
// and only rows the server really has.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { decodePolicies } from '#lib/enterprise.ts';
import { rowsOf } from '#lib/keys/dom.ts';

/** What left the page, and the way to answer it: Kit's own `enhance` needs a running app to take an answer. */
const wire = vi.hoisted(() => ({ sent: [] as string[], answer: async () => {} }));
vi.mock('$app/forms', () => ({
	enhance: (form: HTMLFormElement, submit: (i: { cancel: () => void; submitter: HTMLElement | null }) => undefined | ((r: unknown) => Promise<void>)) => {
		form.addEventListener('submit', (e) => {
			if (e.defaultPrevented) return;
			e.preventDefault();
			let cancelled = false;
			const body = String(new URLSearchParams(new FormData(form) as never));
			const done = submit({ cancel: () => (cancelled = true), submitter: (e as SubmitEvent).submitter });
			if (cancelled) return;
			wire.sent.push(body);
			wire.answer = async () => done?.({ result: { type: 'success', status: 200, data: { ok: true } }, update: async () => {} });
		});
	}
}));
const { default: Page } = await import('./+page.svelte');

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
	wire.sent.length = 0;
});

function render(raw: Record<string, unknown> | null) {
	const data = { policies: raw && decodePolicies(raw), org: null };
	app = mount(Page, { target: document.body, props: { data: data as never, params: {} as never, form: null as never } });
	flushSync();
	return [...document.querySelectorAll('tbody tr')];
}
const press = (el: Element, key: string) => {
	el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
	flushSync();
};
async function open(row: Element) {
	row.querySelector('button')!.click();
	flushSync();
	await tick();
	const form = document.querySelector('form')!;
	return { form, submit: form.querySelector<HTMLButtonElement>('button[type=submit]')! };
}
function choose(form: Element, value: string) {
	form.querySelector<HTMLInputElement>(`input[value="${value}"]`)!.click();
	flushSync();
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

	it('a policy opens in its own row, on the value it has, and that row is none for the cursor', async () => {
		const main = document.createElement('main');
		main.id = 'conteudo';
		const rows = render({ ...OLD, registration: 'invite-only', registration_source: 'env' });
		main.append(...document.body.childNodes);
		document.body.append(main);
		const opener = rows[0].querySelector('button')!;
		expect(opener.getAttribute('aria-expanded')).toBe('false');
		const { form } = await open(rows[0]);
		expect(opener.getAttribute('aria-expanded')).toBe('true');
		expect(form.closest('tr')!.previousElementSibling).toBe(rows[0]);
		expect((document.activeElement as HTMLInputElement).value).toBe('invite-only');
		expect(rowsOf()).toEqual(rows);
		// Only one at a time.
		await open(rows[1]);
		expect(document.querySelectorAll('form[action]')).toHaveLength(1);
		expect(opener.getAttribute('aria-expanded')).toBe('false');
	});

	it('by keyboard: j and k choose, Enter goes to the button and never sends, Esc closes and gives the focus back', async () => {
		const rows = render({ ...OLD, registration: 'invite-only', registration_source: 'env' });
		const { form, submit } = await open(rows[0]);
		const sent = vi.fn((e: Event) => e.preventDefault());
		form.addEventListener('submit', sent);
		const at = () => document.activeElement as HTMLInputElement;
		press(at(), form.querySelector('input[type=radio]') === at() ? 'j' : 'k');
		expect(at().value).toBe('open');
		expect(at().checked).toBe(true);
		press(at(), 'Enter');
		expect(document.activeElement).toBe(submit);
		expect(sent).not.toHaveBeenCalled();
		press(submit, 'Escape');
		expect(document.querySelector('form')).toBeNull();
		expect(document.activeElement).toBe(rows[0].querySelector('button'));
	});

	describe('sending', () => {
		const settle = async () => {
			await new Promise((r) => setTimeout(r, 0));
			flushSync();
		};
		const asking = () => document.querySelector<HTMLDialogElement>('dialog.keyconfirm[open]');
		const CASES = [
			['registration', 'open', 0],
			['password_login', 'admin_only', 1],
			['password_login', 'disabled', 1]
		] as const;

		it('a held Enter does nothing, on the choice and on the button', async () => {
			const { form, submit } = await open(render({ ...OLD, registration: 'open', registration_source: 'panel' })[0]);
			choose(form, 'invite-only');
			const radio = form.querySelector<HTMLInputElement>('input:checked')!;
			radio.focus();
			for (const el of [radio, submit]) {
				const e = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true });
				el.dispatchEvent(e);
				expect(e.defaultPrevented).toBe(true);
			}
			expect(document.activeElement).toBe(radio);
			await settle();
			expect(wire.sent).toEqual([]);
		});

		it.each(CASES)('%s to %s asks first, on Cancel, and a second Enter takes it back', async (key, value, at) => {
			const { form, submit } = await open(render({ ...OLD, registration: 'invite-only', registration_source: 'env' })[at]);
			choose(form, value);
			submit.focus();
			submit.click();
			await settle();
			expect(asking()).not.toBeNull();
			expect((document.activeElement as HTMLElement).hasAttribute('data-cancel')).toBe(true);
			(document.activeElement as HTMLElement).click();
			await settle();
			expect(asking()).toBeNull();
			expect(wire.sent).toEqual([]);
			// And the confirmed path: one request, with the choice.
			submit.click();
			await settle();
			press(asking()!, 'y');
			await settle();
			submit.click();
			await settle();
			expect(asking()).toBeNull();
			expect(wire.sent).toEqual([`key=${key}&value=${value}`]);
		});

		it('signing in again goes at once, whatever is chosen: it is no change to ask about', async () => {
			const { form } = await open(render(OLD)[0]);
			choose(form, 'disabled');
			const again = Object.assign(document.createElement('button'), { type: 'submit' });
			again.setAttribute('formaction', '/sair');
			form.append(again);
			again.click();
			await settle();
			expect(asking()).toBeNull();
			expect(wire.sent).toHaveLength(1);
		});

		it('any other button with an address of its own is still asked about', async () => {
			const { form } = await open(render(OLD)[0]);
			choose(form, 'disabled');
			const other = Object.assign(document.createElement('button'), { type: 'submit' });
			other.setAttribute('formaction', '?/password_login');
			form.append(other);
			other.click();
			await settle();
			expect(asking()).not.toBeNull();
			expect(wire.sent).toHaveLength(0);
		});

		it('Esc in the question leaves the policy open', async () => {
			const { form, submit } = await open(render(OLD)[0]);
			choose(form, 'disabled');
			submit.click();
			await settle();
			press(document.activeElement!, 'Escape');
			expect(document.querySelector('form[action="?/set"]')).toBe(form);
		});

		it('closing sign-up goes at once', async () => {
			const { form, submit } = await open(render({ ...OLD, registration: 'open', registration_source: 'panel' })[0]);
			choose(form, 'invite-only');
			submit.click();
			await settle();
			expect(asking()).toBeNull();
			expect(wire.sent).toEqual(['key=registration&value=invite-only']);
		});

		it('a save that ends after another policy was opened leaves that one open', async () => {
			const rows = render({ ...OLD, registration: 'open', registration_source: 'panel' });
			const { form, submit } = await open(rows[0]);
			choose(form, 'invite-only');
			submit.click();
			await settle();
			await open(rows[1]);
			await wire.answer();
			await settle();
			expect(rows[1].querySelector('button')!.getAttribute('aria-expanded')).toBe('true');
			// Its own save does close it.
			choose(document.querySelector('form[action]')!, 'disabled');
			document.querySelector<HTMLButtonElement>('form[action] button[type=submit]')!.click();
			await settle();
			press(asking()!, 'y');
			await settle();
			await wire.answer();
			await settle();
			expect(rows[1].querySelector('button')!.getAttribute('aria-expanded')).toBe('false');
		});
	});

	it('opening names the exposure before it can be confirmed', async () => {
		const rows = render({ ...OLD, registration: 'invite-only', registration_source: 'env' });
		const { form, submit } = await open(rows[0]);
		expect(form.textContent).not.toContain(EXPOSURE);
		expect(submit.disabled).toBe(true);
		choose(form, 'open');
		expect(form.querySelector('[role="status"] .warn')!.textContent).toContain(EXPOSURE);
		expect(submit.disabled).toBe(false);
		expect(submit.classList.contains('danger')).toBe(true);
		expect(submit.textContent?.trim()).toBe('Abrir a criação de contas');
		expect(form.getAttribute('action')).toBe('?/set');
		expect(Object.fromEntries(new FormData(form))).toEqual({ key: 'registration', value: 'open' });
	});

	it('closing is a plain save', async () => {
		const rows = render({ ...OLD, registration: 'open', registration_source: 'panel' });
		const { form, submit } = await open(rows[0]);
		choose(form, 'invite-only');
		expect(submit.classList.contains('danger')).toBe(false);
		expect(form.textContent).not.toContain(EXPOSURE);
		expect(submit.textContent?.trim()).toBe('Salvar');
	});

	it('turning password sign-in off says who is left out', async () => {
		const rows = render(OLD);
		const { form, submit } = await open(rows[0]);
		choose(form, 'disabled');
		expect(form.querySelector('.warn')!.textContent).toBe('Quem não tem SSO deixa de entrar.');
		expect(submit.classList.contains('danger')).toBe(true);
	});

	it('shows the notice when the server has no policies', () => {
		expect(render(null)).toHaveLength(0);
		expect(document.body.textContent).toContain('ainda não tem políticas editáveis');
	});
});
