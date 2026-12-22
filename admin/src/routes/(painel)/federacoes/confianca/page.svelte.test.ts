// The trusted-servers page (SPEC-ENTERPRISE §14, E6): unverified pending key, no one-click re-pin.
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import Page from './+page.svelte';
import { pt } from '#lib/i18n/index.ts';
import type { Trust } from '#lib/trust.ts';

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
	this.setAttribute('open', '');
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
	this.removeAttribute('open');
	this.dispatchEvent(new Event('close'));
};

const FP = 'a1b2 c3d4 e5f6 0718 293a 4b5c 6d7e 8f90';
const PENDING = '0000 1111 2222 3333 4444 5555 6666 7777';
const trust: Trust = {
	id: '44444444-5555-4666-8777-888888888888',
	url: 'https://lumi.parceiro.example',
	fingerprint: FP,
	orgName: 'Parceiro',
	level: 'link',
	ceiling: ['note.read'],
	allowedSubjects: null,
	expiresAt: null,
	status: 'active',
	approvedBy: null,
	approvedAt: '2026-12-01T10:00:00Z',
	previousFingerprint: null,
	previousUntil: null,
	pendingFingerprint: PENDING,
	pendingAt: '2026-12-16T10:00:00Z',
	rotatedAt: null,
	revokedAt: null,
	links: 1,
	linksKeyMismatch: 1
};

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

describe('trusted servers page', () => {
	it('carries no pré-lançamento mark and shows a notice on servers without E6', () => {
		const body = render({ available: false });
		expect(body.textContent).not.toContain('pré-lançamento');
		expect(body.textContent).toContain('ainda não tem confiança');
		expect([...body.querySelectorAll('button')].some((b) => b.textContent?.includes('Aprovar'))).toBe(false);
	});

	it('shows the pending key as unverified and never pre-fills a re-pin from it', () => {
		const body = render({ available: true, trusts: [trust], self: { fingerprint: FP, url: null }, health: [], books: {} });
		// On the line itself, with the links it stopped; the key and what can be done are in the open line.
		expect(body.querySelector('td.why .alert')!.textContent).toBe(`${pt.trust.pending.label} · 1 vínculo parado`);
		body.querySelector<HTMLElement>('[data-open]')!.click();
		flushSync();
		const banner = body.querySelector('.banner.alert')!;
		expect(banner.textContent).toContain('NÃO VERIFICADA');
		expect(banner.textContent).toContain(PENDING);
		expect(banner.querySelectorAll('button, a, form')).toHaveLength(0);
		expect(body.textContent).toContain('outra chave');
		const repin = [...body.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Fixar chave')!;
		repin.click();
		flushSync();
		const dialog = [...document.querySelectorAll('dialog')].find((d) => d.hasAttribute('open'))!;
		const inputs = [...dialog.querySelectorAll<HTMLInputElement>('input:not([type=hidden])')];
		expect(inputs.map((i) => i.name)).toEqual(['public_key', 'fingerprint']);
		expect(inputs.every((i) => i.value === '')).toBe(true);
		expect(dialog.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
		const values = [...document.querySelectorAll<HTMLInputElement>('input')].map((i) => i.value.replace(/\s/g, ''));
		expect(values).not.toContain(PENDING.replace(/\s/g, ''));
	});

	it('revoke asks for the typed host', () => {
		const body = render({ available: true, trusts: [trust], self: { fingerprint: FP, url: null }, health: null, books: {} });
		body.querySelector<HTMLButtonElement>('button[data-key="d"]')!.click();
		flushSync();
		const dialog = [...document.querySelectorAll('dialog')].find((d) => d.hasAttribute('open'))!;
		expect(dialog.querySelector('form')?.getAttribute('action')).toBe('?/revoke');
		expect(dialog.textContent).toContain('lumi.parceiro.example');
		expect(dialog.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
	});
});
