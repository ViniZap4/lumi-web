import { redirect } from '@sveltejs/kit';
import { isUUID } from '#lib/admin.ts';
import {
	ORG_ROLES,
	ownerList,
	ORG_SLUG_RE,
	RETENTION_DEFAULT,
	RETENTION_MAX,
	RETENTION_MIN,
	type OrgRole
} from '#lib/enterprise.ts';
import { fmt } from '#lib/i18n/format.ts';
import { confirmed } from '#lib/rules.ts';
import { act, field, invalid, isPerson, privileged, read } from '#lib/server/api.ts';
import { cursorOf, searchOf } from '#lib/server/guard.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const q = searchOf(event.url);
	const after = cursorOf(event.url);
	const org = await read(event, (api) => api.org());
	const members = org ? await read(event, (api) => api.orgMembers({ q, after, limit: 50 })) : null;
	return {
		org,
		members: members?.items ?? [],
		next: members?.next ?? null,
		q: q ?? '',
		person: isPerson(event),
		retention: { min: RETENTION_MIN, max: RETENTION_MAX, default: RETENTION_DEFAULT }
	};
};

const defaultRole = (v: string): 'member' | 'guest' | null => (v === 'member' || v === 'guest' ? v : null);

export const actions: Actions = {
	create: async (event) => {
		const t = event.locals.t.org.create;
		const data = await event.request.formData();
		const name = field(data, 'name').trim();
		const slug = field(data, 'slug').trim();
		const role = defaultRole(field(data, 'default_role') || 'member');
		const days = Number(field(data, 'retention'));
		const owners = ownerList(field(data, 'owners'));
		if (!name || name.length > 120) return invalid(t.nameError);
		if (!ORG_SLUG_RE.test(slug)) return invalid(t.slugError);
		if (!role) return invalid(t.roleError);
		if (!Number.isInteger(days) || days < RETENTION_MIN || days > RETENTION_MAX) return invalid(t.retentionError);
		if (owners.length === 0) return invalid(t.ownersError);
		const result = await privileged(event, data, fmt(t.message, { name }), (api) =>
			api.createOrg({ name, slug, defaultRole: role, auditRetentionDays: days, owners })
		);
		return result;
	},
	update: async (event) => {
		const t = event.locals.t.org.edit;
		const data = await event.request.formData();
		const name = field(data, 'name').trim();
		const role = defaultRole(field(data, 'default_role'));
		if (!name || name.length > 120) return invalid(t.nameError);
		if (!role) return invalid(t.roleError);
		return act(event, t.message, (api) => api.updateOrg({ name, defaultRole: role }));
	},
	delete: async (event) => {
		const t = event.locals.t.org.remove;
		const data = await event.request.formData();
		const org = await read(event, (api) => api.org());
		if (!org) return invalid(t.gone);
		if (!confirmed(field(data, 'confirm'), org.slug)) return invalid(t.typeError);
		const result = await privileged(event, data, t.message, (api) =>
			api.deleteOrg()
		);
		if ('ok' in result && result.ok) redirect(303, '/organizacao');
		return result;
	},
	/** Owner and admin changes need step-up (§15.2); a 428 brings the password field. */
	role: async (event) => {
		const t = event.locals.t.org.role;
		const data = await event.request.formData();
		const user = field(data, 'user').toLowerCase();
		const role = field(data, 'role') as OrgRole;
		if (!isUUID(user)) return invalid(t.invalid);
		if (!ORG_ROLES.includes(role)) return invalid(t.invalid);
		const name = field(data, 'username') || user;
		return privileged(event, data, fmt(t.message, { name, role: event.locals.t.org.roles[role] }), (api) =>
			api.setOrgRole(user, role)
		);
	}
};
