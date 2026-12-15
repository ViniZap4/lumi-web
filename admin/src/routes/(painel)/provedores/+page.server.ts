import { isUUID } from '#lib/admin.ts';
import { decodeProviders } from '#lib/enterprise.ts';
import { fmt } from '#lib/i18n/format.ts';
import { confirmed } from '#lib/rules.ts';
import { type Context, field, invalid, privileged, read } from '#lib/server/api.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Identity providers (SPEC-ENTERPRISE §9, §15.1; wave E2). The routes may not exist on this server yet: a 404 hides
 * the page's content behind a notice instead of failing.
 */
export const load: PageServerLoad = async (event) => {
	const providers = await read(event, (api) => api.optional('/providers', decodeProviders));
	return { available: providers !== null, providers: providers ?? [] };
};

async function find(event: Context, id: string) {
	const all = await read(event, (api) => api.optional('/providers', decodeProviders));
	return all?.find((p) => p.id === id) ?? null;
}

export const actions: Actions = {
	/** Enabling or disabling a provider is a privilege action (§15.2); disabling ends its sessions (§9.8). */
	toggle: async (event) => {
		const t = event.locals.t.providers;
		const data = await event.request.formData();
		const id = field(data, 'provider').toLowerCase();
		if (!isUUID(id)) return invalid(t.invalid);
		const p = await find(event, id);
		if (!p) return invalid(t.invalid);
		const enabled = !p.enabled;
		return privileged(event, data, fmt(enabled ? t.enabledMsg : t.disabledMsg, { name: p.name || p.slug }), (api) =>
			api.change('PATCH', `/providers/${id}`, { enabled })
		);
	},
	delete: async (event) => {
		const t = event.locals.t.providers;
		const data = await event.request.formData();
		const id = field(data, 'provider').toLowerCase();
		if (!isUUID(id)) return invalid(t.invalid);
		const p = await find(event, id);
		if (!p) return invalid(t.invalid);
		if (!confirmed(field(data, 'confirm'), p.slug)) return invalid(t.typeError);
		return privileged(event, data, fmt(t.deletedMsg, { name: p.name || p.slug }), (api) =>
			api.change('DELETE', `/providers/${id}`)
		);
	}
};
