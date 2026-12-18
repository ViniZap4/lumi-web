import { isUUID } from '#lib/admin.ts';
import { fmt } from '#lib/i18n/format.ts';
import { confirmed } from '#lib/rules.ts';
import { type Context, field, invalid, privileged, read, readOptional } from '#lib/server/api.ts';
import { WEBHOOK_ACTIONS, statusFilter, type AdminWebhook, type WebhookAction } from '#lib/webhooks.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Outbound webhooks across books (SPEC-EVENTS §11): host and masked path, status and its reason, counts. Personal books
 * show their owner's username and a short id, never their name (SPEC-ENTERPRISE §7.1). A server without the webhook
 * layer answers 404: the page shows a notice.
 */
export const load: PageServerLoad = async (event) => {
	const status = statusFilter(event.url.searchParams.get('estado'));
	const items = await read(event, (api) => api.webhooks({ status }));
	if (items === null) return { available: false as const };
	const [stats, vaults] = await Promise.all([
		readOptional(event, (api) => api.webhookStats()),
		items.length ? readOptional(event, (api) => api.vaults({ limit: 200 })) : Promise.resolve(null)
	]);
	const books: Record<string, { name: string | null; owner: string }> = {};
	for (const v of vaults?.items ?? []) {
		books[v.id] = { name: v.kind === 'personal' ? null : v.name, owner: v.owner.username };
	}
	return { available: true as const, items, stats, books, status: status ?? null };
};

async function find(event: Context, id: string): Promise<AdminWebhook | null> {
	const list = await read(event, (api) => api.webhooks());
	return list?.find((w) => w.id === id) ?? null;
}

function act(action: WebhookAction | 'delete') {
	return async (event: Parameters<Actions[string]>[0]) => {
		const t = event.locals.t.webhooks;
		const data = await event.request.formData();
		const id = field(data, 'webhook').toLowerCase();
		if (!isUUID(id)) return invalid(t.errors.gone);
		const current = await find(event, id);
		if (!current) return invalid(t.errors.gone);
		// Destructive actions are confirmed by the typed host, checked here as well as in the dialog.
		if ((action === 'delete' || action === 'disable') && !confirmed(field(data, 'confirm'), current.host)) {
			return invalid(t.dialog.typeHost);
		}
		const done = fmt(t.done[action], { host: current.host });
		return privileged(
			event,
			data,
			done,
			(api) => (action === 'delete' ? api.deleteWebhook(id) : api.webhookAction(id, action)),
			{ notFound: t.errors.gone, unprocessable: t.errors.unverified }
		);
	};
}

export const actions: Actions = {
	...Object.fromEntries(WEBHOOK_ACTIONS.map((a) => [a, act(a)])),
	delete: act('delete')
};
