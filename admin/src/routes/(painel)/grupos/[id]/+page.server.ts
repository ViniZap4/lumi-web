import { error, redirect } from '@sveltejs/kit';
import { isUUID } from '#lib/admin.ts';
import { GROUP_ROLES, type GroupRole, flattenTree, parentChoices } from '#lib/enterprise.ts';
import { fmt } from '#lib/i18n/format.ts';
import type { Bundle } from '#lib/i18n/index.ts';
import { normalizeUsername, confirmed } from '#lib/rules.ts';
import { act, field, invalid, isPerson, privileged, read, readOptional } from '#lib/server/api.ts';
import type { Actions, PageServerLoad } from './$types';

function groupId(raw: string, t: Bundle): string {
	const id = raw.toLowerCase();
	if (!isUUID(id)) error(404, t.groups.detail.notFound);
	return id;
}

export const load: PageServerLoad = async (event) => {
	const id = groupId(event.params.id, event.locals.t);
	const [[group, members, tree], books] = await Promise.all([
		read(event, (api) => Promise.all([api.group(id), api.groupMembers(id), api.groupTree()])),
		// The books this group's grants reach (inheritance included), from the access matrix: one row per book.
		readOptional(event, async (api) => {
			const [rows, vaults] = await Promise.all([api.accessMatrix({ group: id }), api.vaults({ limit: 200 })]);
			const names = new Map(vaults.items.map((v) => [v.id, v]));
			const seen = new Map<string, { id: string; slug: string; name: string; members: number }>();
			for (const r of rows) {
				const b = seen.get(r.vault) ?? { id: r.vault, slug: names.get(r.vault)?.slug ?? '', name: names.get(r.vault)?.name ?? '', members: 0 };
				b.members++;
				seen.set(r.vault, b);
			}
			return [...seen.values()].sort((a, b) => (a.name || a.slug).localeCompare(b.name || b.slug));
		})
	]);
	const flat = flattenTree(tree);
	const byId = new Map(flat.map((r) => [r.node.id, r.node]));
	const parentOf = new Map<string, string>();
	for (const { node } of flat) for (const c of node.children) parentOf.set(c.id, node.id);
	// Ancestors for the breadcrumb, root first (the depth cap bounds the walk).
	const path: { id: string; name: string }[] = [];
	for (let cur = parentOf.get(id), n = 0; cur && n < 6; cur = parentOf.get(cur), n++) {
		const node = byId.get(cur);
		if (node) path.unshift({ id: node.id, name: node.name });
	}
	const children = byId.get(id)?.children.map((c) => ({ id: c.id, name: c.name, slug: c.slug, members: c.members })) ?? [];
	const parents = parentChoices(tree, id).map((n) => ({ id: n.id, name: n.name, slug: n.slug }));
	return { group, members, path, children, parents, books, person: isPerson(event) };
};

const role = (v: string): GroupRole | null => ((GROUP_ROLES as readonly string[]).includes(v) ? (v as GroupRole) : null);

export const actions: Actions = {
	update: async (event) => {
		const id = groupId(event.params.id, event.locals.t);
		const t = event.locals.t.groups.detail.edit;
		const data = await event.request.formData();
		const name = field(data, 'name').trim();
		const description = field(data, 'description').trim();
		if (!name || name.length > 120) return invalid(t.nameError);
		if (description.length > 500) return invalid(t.descError);
		return act(event, t.message, (api) => api.updateGroup(id, { name, description }));
	},
	/** Re-parenting changes inherited grants: org admins only, step-up (§4.3, §15.2). */
	reparent: async (event) => {
		const id = groupId(event.params.id, event.locals.t);
		const t = event.locals.t.groups.detail.move;
		const data = await event.request.formData();
		const parent = field(data, 'parent').toLowerCase();
		if (parent && !isUUID(parent)) return invalid(t.invalid);
		return privileged(event, data, t.message, (api) =>
			api.reparentGroup(id, parent || null)
		);
	},
	delete: async (event) => {
		const id = groupId(event.params.id, event.locals.t);
		const t = event.locals.t.groups.detail.remove;
		const data = await event.request.formData();
		const group = await read(event, (api) => api.group(id));
		if (!confirmed(field(data, 'confirm'), group.slug)) return invalid(t.typeError);
		const result = await privileged(event, data, fmt(t.message, { name: group.name }), (api) =>
			api.deleteGroup(id)
		);
		if ('ok' in result && result.ok) redirect(303, '/grupos');
		return result;
	},
	/** Adds a person by username, or changes a member's role. Needs an lps_ session (§15.1); self-join asks step-up. */
	member: async (event) => {
		const id = groupId(event.params.id, event.locals.t);
		const t = event.locals.t.groups.detail.member;
		const data = await event.request.formData();
		const r = role(field(data, 'role'));
		if (!r) return invalid(t.roleError);
		let user = field(data, 'user').toLowerCase();
		const username = normalizeUsername(field(data, 'username'));
		if (!isUUID(user)) {
			if (!username) return invalid(t.userError);
			const found = await read(event, (api) => api.users({ q: username, limit: 20 }));
			const match = found.items.find((u) => u.username === username);
			if (!match) return invalid(fmt(t.unknownUser, { name: username }));
			user = match.id;
		}
		const name = username || field(data, 'label') || user;
		return privileged(event, data, fmt(t.message, { name, role: event.locals.t.groups.roles[r] }), (api) =>
			api.setGroupMember(id, user, r)
		);
	},
	removeMember: async (event) => {
		const id = groupId(event.params.id, event.locals.t);
		const t = event.locals.t.groups.detail.removeMember;
		const data = await event.request.formData();
		const user = field(data, 'user').toLowerCase();
		if (!isUUID(user)) return invalid(t.invalid);
		const name = field(data, 'label') || user;
		return privileged(event, data, fmt(t.message, { name }), (api) =>
			api.removeGroupMember(id, user)
		);
	}
};
