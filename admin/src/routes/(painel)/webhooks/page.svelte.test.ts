// The /webhooks page (SPEC-EVENTS §11): masked receivers, reasons, a personal book by owner only, and the
// destructive actions behind a typed-host confirm.
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import Page from './+page.svelte';
import { decodeWebhook } from '#lib/webhooks.ts';

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
	this.setAttribute('open', '');
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
	this.removeAttribute('open');
	this.dispatchEvent(new Event('close'));
};

const A = '55555555-6666-4777-8888-999999999999';
const B = '66666666-6666-4777-8888-999999999999';
const V = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const P = '77777777-6666-4555-8444-333333333333';
const raw = (over: Record<string, unknown>) => ({
	id: A, vault_id: V, owner_id: V, host: 'hooks.example.com', url_masked: 'https://hooks.example.com/services/…',
	types: ['note.*'], scope: 'ids', status: 'active', created_at: '2026-12-17T10:00:00Z', pending: 0, dead: 0,
	success_rate_24h: null, ...over
});

let app: Record<string, unknown> | null = null;
afterEach(() => {
	if (app) unmount(app);
	app = null;
	document.body.innerHTML = '';
});

function render(data: Record<string, unknown>) {
	app = mount(Page, { target: document.body, props: { data: data as never, params: {} as never, form: null as never } });
	flushSync();
	return document.body;
}

describe('/webhooks page', () => {
	it('shows a notice without the webhook layer', () => {
		const body = render({ available: false });
		expect(body.textContent).toContain('não envia webhooks');
		expect(body.querySelectorAll('button')).toHaveLength(0);
	});

	it('lists masked receivers, reasons and a personal book by owner only; delete asks for the typed host', () => {
		const items = [raw({}), raw({ id: B, vault_id: P, status: 'disabled', disabled_reason: 'failing', host: 'x.example.net', url_masked: 'https://x.example.net/…' })].map(decodeWebhook);
		const body = render({
			available: true, items, status: null,
			stats: { subscriptions: { active: 1, disabled: 1 }, deliveries: { pending: 0, dead: 3 }, oldestPendingSeconds: 0 },
			books: { [V]: { name: 'Diário', owner: 'ana' }, [P]: { name: null, owner: 'bia' } }
		});
		const rows = body.querySelectorAll('[data-testid="webhook-row"]');
		expect(rows[0].textContent).toContain('https://hooks.example.com/services/…');
		expect(rows[0].textContent).toContain('Diário');
		expect(rows[1].textContent).toContain('@bia');
		expect(rows[1].querySelector('[data-testid="webhook-reason"]')!.textContent).toContain('falhando há 5 dias');
		expect([...rows[1].querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual(['Retomar', 'Apagar']);
		rows[0].querySelector<HTMLButtonElement>('button[data-key="d"]')!.click();
		flushSync();
		const dialog = [...document.querySelectorAll('dialog')].find((d) => d.hasAttribute('open'))!;
		expect(dialog.querySelector('form')?.getAttribute('action')).toBe('?/delete');
		expect(dialog.textContent).toContain('hooks.example.com');
		expect(dialog.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
	});
});
