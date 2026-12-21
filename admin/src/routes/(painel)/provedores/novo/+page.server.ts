import { redirect } from '@sveltejs/kit';
import { items } from '#lib/enterprise.ts';
import { fmt } from '#lib/i18n/format.ts';
import { decodeProvider, freeSlug, isPreset, parseProvider } from '#lib/providers.ts';
import { field, invalid, privileged, read, readOptional } from '#lib/server/api.ts';
import { providerFailure } from '#lib/server/providers.ts';
import type { Actions, PageServerLoad } from './$types';

/** Step 1 of the setup: pick a preset (?tipo=), then its few fields. */
export const load: PageServerLoad = async (event) => {
	const tipo = event.url.searchParams.get('tipo');
	const preset = isPreset(tipo) ? tipo : null;
	const [all, org] = await Promise.all([
		read(event, (api) => api.optional('/providers', (raw) => items(raw, decodeProvider))),
		readOptional(event, (api) => api.org())
	]);
	if (all === null) redirect(303, '/provedores');
	return { preset, slug: preset ? freeSlug(preset, all.map((p) => p.slug)) : '', hasOrg: org !== null };
};

export const actions: Actions = {
	/** Saves it turned off and goes to step 2, where the callback URL (which needs the id) is. */
	default: async (event) => {
		const t = event.locals.t.providers;
		const data = await event.request.formData();
		const preset = field(data, 'preset');
		if (!isPreset(preset)) return invalid(t.errors.not_supported);
		const parsed = parseProvider((n) => field(data, n), preset, null);
		if (!parsed.ok) return invalid(t.fields[parsed.field], { field: parsed.field === 'link_domains' ? 'domains' : parsed.field });
		let id = '';
		const result = await privileged(
			event,
			data,
			fmt(t.savedMsg, { name: parsed.name }),
			async (api) => {
				id = await api.send('POST', '/providers', parsed.body, (raw) => decodeProvider(raw).id);
			},
			{},
			providerFailure(event)
		);
		if ('ok' in result && result.ok) redirect(303, `/provedores/${id}`);
		return result;
	}
};
