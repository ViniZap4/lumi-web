// Webhooks across books (SPEC-EVENTS §11) through the BFF, against a fake admin API: the list decoder keeps only the
// host and masked path, personal books show the owner and a short id (never their name), the page shows a notice
// without the webhook layer, every action steps up on 428, disable and delete ask for the typed host, and the
// feature probe hides the rail item on servers without webhooks.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { forgetFeatures, features } from '#lib/server/features.ts';
import { NAV, shown } from '#lib/nav.ts';
import { actionsFor, decodeWebhook, pct, statusFilter } from '#lib/webhooks.ts';
import { actions, load } from '../routes/(painel)/webhooks/+page.server.ts';
import { USER_ID, VAULT_ID, fakeApi, json, noContent, vault } from './fake-api.ts';
import { actionEvent, outcome } from './event.ts';

type Any = (e: never) => unknown;
const run = (fn: unknown, ev: unknown) => outcome(() => (fn as Any)(ev as never));

const HOOK = '55555555-6666-4777-8888-999999999999';
const PERSONAL = '77777777-6666-4555-8444-333333333333';

function hook(over: Record<string, unknown> = {}) {
	return {
		id: HOOK,
		vault_id: VAULT_ID,
		owner_id: USER_ID,
		host: 'hooks.example.com',
		url_masked: 'https://hooks.example.com/services/…?…',
		types: ['note.*'],
		filter: {},
		scope: 'ids',
		ordered: false,
		status: 'active',
		sub_seq: 3,
		rotating: false,
		created_at: '2026-12-17T10:00:00Z',
		pending: 2,
		dead: 1,
		success_rate_24h: 0.75,
		...over
	};
}

const loadEvent = (query = '') => {
	const ev = actionEvent({ path: `/webhooks${query}` });
	return { ...ev, url: new URL(`https://lumi-admin.tail1234.ts.net/webhooks${query}`) };
};

afterEach(() => {
	vi.unstubAllGlobals();
	forgetFeatures();
});

describe('webhooks: decoder and helpers', () => {
	it('keeps only the masked fields, never a URL or secret a server might add', () => {
		const w = decodeWebhook(hook({ url: 'https://hooks.example.com/services/T0K3N', secret: 'whsec_x', disabled_reason: '' }));
		expect(JSON.stringify(w)).not.toContain('T0K3N');
		expect(JSON.stringify(w)).not.toContain('whsec_');
		expect(w).toMatchObject({ host: 'hooks.example.com', urlMasked: 'https://hooks.example.com/services/…?…', disabledReason: null, successRate24h: 0.75 });
		expect(() => decodeWebhook(hook({ status: 'weird' }))).toThrow();
	});

	it('offers the actions each status allows', () => {
		expect(actionsFor('active')).toEqual(['pause', 'disable']);
		expect(actionsFor('paused')).toEqual(['resume', 'disable']);
		expect(actionsFor('disabled')).toEqual(['resume']);
		expect(statusFilter('paused')).toBe('paused');
		expect(statusFilter('x')).toBeUndefined();
		expect(pct(0.756)).toBe(76);
		expect(pct(null)).toBeNull();
	});
});

describe('webhooks: load', () => {
	it('lists with stats; a personal book shows the owner, never its name', async () => {
		const api = fakeApi({
			'GET /webhooks': () => json({ items: [hook(), hook({ id: PERSONAL, vault_id: PERSONAL, status: 'disabled', disabled_reason: 'failing' })] }),
			'GET /webhooks/stats': () => json({ subscriptions: { active: 1, disabled: 1 }, deliveries: { pending: 2, dead: 1 }, oldest_pending_seconds: 90 }),
			'GET /vaults': () =>
				json({ items: [vault(), vault({ id: PERSONAL, name: 'Diário íntimo', kind: 'personal' })], more: false, next: null })
		});
		const r = (await run(load, loadEvent('?estado=disabled'))).value as Record<string, any>;
		expect(r.available).toBe(true);
		expect(api.calls[0].url.search).toBe('?status=disabled');
		expect(r.items).toHaveLength(2);
		expect(r.books[VAULT_ID]).toEqual({ name: 'Diário', owner: 'ana' });
		expect(r.books[PERSONAL]).toEqual({ name: null, owner: 'ana' });
		expect(JSON.stringify(r)).not.toContain('Diário íntimo');
		expect(r.stats.oldestPendingSeconds).toBe(90);
	});

	it('a server without the webhook layer (404) is a notice, not an error page', async () => {
		fakeApi({});
		const r = await run(load, loadEvent());
		expect(r.value).toEqual({ available: false });
	});
});

describe('webhooks: admin actions', () => {
	const form = (entries: Record<string, string>) => actionEvent({ path: '/webhooks', form: entries });

	it('pauses with step-up: 428 asks the password, then the same action goes again', async () => {
		let stepped = false;
		const routes = {
			'GET /webhooks': () => json({ items: [hook()] }),
			'POST /step-up': () => {
				stepped = true;
				return json({ expires_at: '2099-01-01T00:00:00Z' });
			},
			[`POST /webhooks/${HOOK}/pause`]: () => (stepped ? noContent() : json({ error: 'step_up_required' }, 428))
		};
		fakeApi(routes);
		const first = await run(actions.pause, form({ webhook: HOOK }));
		expect(first.value).toMatchObject({ status: 428, data: { stepUp: true } });
		const api = fakeApi(routes);
		const again = await run(actions.pause, form({ webhook: HOOK, stepup_password: 'senha-longa-1' }));
		expect(again.value).toMatchObject({ ok: true, message: 'Integração com hooks.example.com pausada.' });
		expect(api.calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual([
			'GET /admin/v1/webhooks',
			'POST /admin/v1/step-up',
			`POST /admin/v1/webhooks/${HOOK}/pause`
		]);
		expect(JSON.stringify(again.value)).not.toContain('senha-longa-1');
	});

	it('disable and delete need the typed host, checked before the API', async () => {
		const api = fakeApi({
			'GET /webhooks': () => json({ items: [hook()] }),
			[`POST /webhooks/${HOOK}/disable`]: () => noContent(),
			[`DELETE /webhooks/${HOOK}`]: () => noContent()
		});
		const wrong = await run(actions.disable, form({ webhook: HOOK, confirm: 'outro.example' }));
		expect(wrong.value).toMatchObject({ status: 400 });
		expect(api.calls.some((c) => c.method !== 'GET')).toBe(false);
		const ok = await run(actions.disable, form({ webhook: HOOK, confirm: 'hooks.example.com' }));
		expect(ok.value).toMatchObject({ ok: true });
		const del = await run(actions.delete, form({ webhook: HOOK, confirm: 'hooks.example.com' }));
		expect(del.value).toMatchObject({ ok: true });
		expect(api.calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url.pathname}`)).toEqual([
			`POST /admin/v1/webhooks/${HOOK}/disable`,
			`DELETE /admin/v1/webhooks/${HOOK}`
		]);
	});

	it('resume of a disabled one that fails the challenge says so; an unknown id is gone', async () => {
		fakeApi({
			'GET /webhooks': () => json({ items: [hook({ status: 'disabled', disabled_reason: 'admin' })] }),
			[`POST /webhooks/${HOOK}/resume`]: () => json({ error: 'endpoint_unverified' }, 422)
		});
		const r = await run(actions.resume, form({ webhook: HOOK }));
		expect(r.value).toMatchObject({ status: 422, data: { message: expect.stringContaining('desafio') } });
		const gone = await run(actions.resume, form({ webhook: '00000000-0000-4000-8000-000000000000' }));
		expect(gone.value).toMatchObject({ status: 400, data: { message: 'Essa integração não existe mais.' } });
		const bad = await run(actions.resume, form({ webhook: '../x' }));
		expect(bad.value).toMatchObject({ status: 400 });
	});
});

describe('webhooks: rail', () => {
	it('shows the page only when the server answers /webhooks/stats, with no `g` key', async () => {
		const item = NAV.find((n) => n.id === 'webhooks')!;
		expect(item.key).toBeUndefined();
		const ev = actionEvent({ path: '/' });
		fakeApi({});
		expect((await features(ev)).webhooks).toBe(false);
		expect(shown(item, await features(ev))).toBe(false);
		forgetFeatures();
		fakeApi({ 'GET /webhooks/stats': () => json({ subscriptions: {}, deliveries: {}, oldest_pending_seconds: 0 }) });
		const f = await features(ev);
		expect(f.webhooks).toBe(true);
		expect(shown(item, f)).toBe(true);
	});
});
