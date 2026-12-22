import { redirect } from '@sveltejs/kit';
import { isUUID } from '#lib/admin.ts';
import { GROUP_SLUG_RE } from '#lib/enterprise.ts';
import { fmt } from '#lib/i18n/format.ts';
import { act, field, invalid } from '#lib/server/api.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	create: async (event) => {
		const t = event.locals.t.groups.create;
		const data = await event.request.formData();
		const slug = field(data, 'slug').trim();
		const name = field(data, 'name').trim();
		const parent = field(data, 'parent').toLowerCase();
		const description = field(data, 'description').trim();
		if (!GROUP_SLUG_RE.test(slug)) return invalid(t.slugError);
		if (!name || name.length > 120) return invalid(t.nameError);
		if (parent && !isUUID(parent)) return invalid(t.parentError);
		if (description.length > 500) return invalid(t.descError);
		let created: string | null = null;
		const result = await act(event, fmt(t.message, { name }), async (api) => {
			created = (await api.createGroup({ slug, name, parentId: parent || null, description })).id;
		});
		if ('ok' in result && result.ok && created) redirect(303, `/grupos/${created}`);
		return result;
	}
};
