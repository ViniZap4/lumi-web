import { error, redirect } from '@sveltejs/kit';
import { isUUID } from '#lib/admin.ts';
import { fmt } from '#lib/i18n/format.ts';
import { decodeMappings, decodeProvider, decodeRawConfig, decodeTest, inputFor, parseProvider } from '#lib/providers.ts';
import { act, field, invalid, privileged, read, readOptional } from '#lib/server/api.ts';
import { others, records, rule, unrule } from '#lib/server/entry-rules.ts';
import { deleteProvider, findProvider, hasProviderTest, providerFailure, toggleProvider } from '#lib/server/providers.ts';
import type { Actions, PageServerLoad } from './$types';

/** One provider: the callback URL and the test (step 2 of the setup, also after a break), its fields and its groups. */
export const load: PageServerLoad = async (event) => {
	const provider = await findProvider(event, event.params.id);
	if (!provider) error(404, event.locals.t.providers.invalid);
	const [canTest, org] = await Promise.all([
		readOptional(event, (api) => hasProviderTest(api, provider.id)),
		readOptional(event, (api) => api.org())
	]);
	const groups = org ? await readOptional(event, async (api) => (await api.groups()).map((g) => ({ id: g.id, name: g.name, slug: g.slug }))) : null;
	const mapping = org
		? await readOptional(event, async (api) => {
				const rows = await api.optional(`/providers/${provider.id}/mappings`, decodeMappings);
				return rows && groups && { rows, groups };
			})
		: null;
	return { provider, groups, canTest: canTest === true, hasOrg: org !== null, mapping };
};

export const actions: Actions = {
	rule,
	unrule,
	others,
	records,
	save: async (event) => {
		const t = event.locals.t.providers;
		const id = event.params.id.toLowerCase();
		const data = await event.request.formData();
		if (!isUUID(id)) return invalid(t.invalid);
		// PATCH replaces `config` whole: the stored one is read here, in the BFF, and only the form's keys change.
		const now = await read(event, (api) =>
			api.optional(`/providers/${id}`, (raw) => ({ provider: decodeProvider(raw), config: decodeRawConfig(raw) }))
		);
		if (!now) return invalid(t.invalid);
		const parsed = parseProvider((n) => field(data, n), now.provider.preset, now.config, now.provider.issuer);
		if (!parsed.ok) return invalid(t.fields[parsed.field], { field: inputFor(parsed.field) });
		return privileged(
			event,
			data,
			fmt(t.savedMsg, { name: parsed.name }),
			(api) => api.change('PATCH', `/providers/${id}`, parsed.body),
			{},
			providerFailure(event)
		);
	},
	toggle: async (event) => toggleProvider(event, await event.request.formData(), event.params.id),
	delete: async (event) => {
		const result = await deleteProvider(event, await event.request.formData(), event.params.id);
		if ('ok' in result && result.ok) redirect(303, '/provedores');
		return result;
	},
	/** Read-only on the server, so no step-up. Works while the provider is off. */
	test: async (event) => {
		const t = event.locals.t.providers.setup;
		const id = event.params.id.toLowerCase();
		if (!isUUID(id)) return invalid(event.locals.t.providers.invalid);
		const out: { test: ReturnType<typeof decodeTest> | null } = { test: null };
		const result = await act(
			event,
			'',
			async (api) => {
				out.test = await api.send('POST', `/providers/${id}/test`, {}, decodeTest);
			},
			{ notFound: t.noTest }
		);
		if (!('ok' in result) || !out.test) return result;
		return { ok: true, message: out.test.ok ? t.testOk : t.testBad, test: out.test };
	},
	/** Links a claim value to a group (§10.4): members only, applied at each sign-in. */
	map: async (event) => {
		const t = event.locals.t.providers;
		const id = event.params.id.toLowerCase();
		const data = await event.request.formData();
		const value = field(data, 'value').trim();
		const group = field(data, 'group').toLowerCase();
		if (!isUUID(id)) return invalid(t.invalid);
		if (!value || new TextEncoder().encode(value).length > 512) return invalid(t.fields.value, { field: 'value' });
		if (!isUUID(group)) return invalid(t.fields.group, { field: 'group' });
		return privileged(
			event,
			data,
			t.mapping.addedMsg,
			(api) => api.change('PUT', `/providers/${id}/mappings`, { value, group_id: group }),
			{},
			providerFailure(event)
		);
	},
	unmap: async (event) => {
		const t = event.locals.t.providers;
		const id = event.params.id.toLowerCase();
		const data = await event.request.formData();
		const mapping = field(data, 'mapping').toLowerCase();
		if (!isUUID(id) || !isUUID(mapping)) return invalid(t.invalid);
		return privileged(
			event,
			data,
			t.mapping.removedMsg,
			(api) => api.change('DELETE', `/providers/${id}/mappings/${mapping}`),
			{},
			providerFailure(event)
		);
	}
};
