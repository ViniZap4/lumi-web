import { items } from '#lib/enterprise.ts';
import { decodeProvider } from '#lib/providers.ts';
import { field, read } from '#lib/server/api.ts';
import { deleteProvider, toggleProvider } from '#lib/server/providers.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Identity providers (SPEC-ENTERPRISE §9, §15.1). An older server has no routes: a 404 hides the page's content behind a
 * notice instead of failing. The two writes ask for step-up (§15.2).
 */
export const load: PageServerLoad = async (event) => {
	const all = await read(event, (api) => api.optional('/providers', (raw) => items(raw, decodeProvider)));
	return {
		available: all !== null,
		providers: (all ?? []).map((p) => ({
			id: p.id,
			slug: p.slug,
			name: p.name,
			preset: p.preset,
			icon: p.icon,
			issuer: p.issuer,
			enabled: p.enabled,
			secretSet: p.secretSet,
			secretUnreadable: p.secretUnreadable
		}))
	};
};

export const actions: Actions = {
	toggle: async (event) => {
		const data = await event.request.formData();
		return toggleProvider(event, data, field(data, 'provider'));
	},
	delete: async (event) => {
		const data = await event.request.formData();
		return deleteProvider(event, data, field(data, 'provider'));
	}
};
