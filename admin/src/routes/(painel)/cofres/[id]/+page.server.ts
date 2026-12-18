import { error, fail, redirect } from '@sveltejs/kit';
import { type AdminError, isInviteId, isUUID } from '#lib/admin.ts';
import { fmt } from '#lib/i18n/format.ts';
import type { Bundle } from '#lib/i18n/index.ts';
import { type Context, act, field, invalid, isPerson, privileged, read, readOptional } from '#lib/server/api.ts';
import { BOOK_KINDS, type BookKind } from '#lib/enterprise.ts';
import { folderStateOf, normalizePrefix, readACL, type FolderState, type RuleFormError } from '#lib/folders.ts';
import { confirmed } from '#lib/rules.ts';
import type { Actions, PageServerLoad } from './$types';

function vaultId(raw: string, t: Bundle): string {
	const id = raw.toLowerCase();
	if (!isUUID(id)) error(404, t.vaults.detail.notFound);
	return id;
}

/** The sentence for a rule form refused before it reached the server. */
function ruleFormMessage(e: RuleFormError, t: Bundle): string {
	const m = t.vaults.detail.folders.form;
	return e === 'prefix' ? m.badPrefix : e === 'empty' ? m.emptyACL : e === 'duplicate' ? m.duplicate : e === 'noManager' ? m.noManager : m.badACL;
}

/**
 * A server without the folder write routes may answer 405 on the existing `/folders` path instead of 404: both read as
 * "not supported yet", never as a generic failure.
 */
function noWriteRoute(message: string) {
	return (e: AdminError) => (e.status === 405 ? fail(405, { ok: false as const, message }) : undefined);
}

/** A rule of this book by id, from the admin list: a rule the server does not list (gone, personal book) is refused. */
async function findRule(event: Context, vault: string, rule: string) {
	const rules = await read(event, (api) => api.folderRules(vault));
	return rules?.find((r) => r.id === rule) ?? null;
}

/**
 * Restricted folders (SPEC-ENTERPRISE §8.9). A personal book is metadata only for admins (§7.1); an older
 * server has no route (404) and says "unavailable"; any other failure is an error state, never a failed page.
 */
async function loadFolders(event: Parameters<PageServerLoad>[0], id: string): Promise<FolderState> {
	const out = await readOptional(event, async (api) => folderStateOf(await api.folderRules(id)));
	return out ?? { state: 'error' };
}

export const load: PageServerLoad = async (event) => {
	const id = vaultId(event.params.id, event.locals.t);
	const [[vault, federations, members], invites, activity] = await Promise.all([
		read(event, (api) =>
			Promise.all([api.vault(id), api.federations({ vault: id, limit: 200 }), api.vaultMembers(id)])
		),
		readOptional(event, (api) => api.invites({ vault: id, state: 'all', limit: 50 })),
		readOptional(event, (api) => api.audit({ vault: id, limit: 12 }))
	]);
	// Enterprise (SPEC-ENTERPRISE §5–§7): only once an organization exists (the vault then carries `kind`). A personal
	// book shows metadata only: no grants, no self-add, no kind change (§7.2).
	const enterprise = vault.kind !== null;
	const personal = vault.kind === 'personal';
	const [grants, groups, folders] = await Promise.all([
		enterprise && !personal ? readOptional(event, (api) => api.grants(id)) : Promise.resolve(null),
		enterprise && !personal ? readOptional(event, (api) => api.groups()) : Promise.resolve(null),
		personal ? Promise.resolve<FolderState>({ state: 'personal' }) : loadFolders(event, id)
	]);
	return {
		enterprise: enterprise ? { grants, groups: groups ?? [], person: isPerson(event) } : null,
		folders,
		vault,
		federations: federations.items,
		members: members.members,
		roles: members.roles,
		invites: invites?.items ?? null,
		activity: activity?.entries ?? null
	};
};

const ADMIN_KINDS: readonly BookKind[] = BOOK_KINDS.filter((k) => k !== 'personal');

export const actions: Actions = {
	/** Creates or changes the grant of a group or the organization (§6.1). Needs a person (§15.1); managing roles step up. */
	grant: async (event) => {
		const id = vaultId(event.params.id, event.locals.t);
		const t = event.locals.t.vaults.detail.access;
		const data = await event.request.formData();
		const kind = field(data, 'subject_kind');
		const subject = field(data, 'subject_id').toLowerCase();
		const role = field(data, 'role_id').toLowerCase();
		if (kind !== 'group' && kind !== 'org') return invalid(t.grantInvalid);
		if (kind === 'group' && !isUUID(subject)) return invalid(t.grantInvalid);
		if (!isUUID(role)) return invalid(t.grantInvalid);
		const noInherit = field(data, 'no_inherit') === 'on';
		return privileged(event, data, t.grantMessage, (api) =>
			api.putGrant(id, { subjectKind: kind, subjectId: kind === 'group' ? subject : null, roleId: role, noInherit })
		);
	},
	deleteGrant: async (event) => {
		const id = vaultId(event.params.id, event.locals.t);
		const t = event.locals.t.vaults.detail.access;
		const data = await event.request.formData();
		const grant = field(data, 'grant').toLowerCase();
		if (!isUUID(grant)) return invalid(t.grantInvalid);
		return privileged(event, data, t.grantRemoved, (api) =>
			api.deleteGrant(id, grant)
		);
	},
	/** Org admins may join group and org books, audited and announced (§7.3). Always step-up; needs a person. */
	selfAdd: async (event) => {
		const id = vaultId(event.params.id, event.locals.t);
		const t = event.locals.t.vaults.detail.access;
		const data = await event.request.formData();
		const role = field(data, 'role_id').toLowerCase();
		if (!isUUID(role)) return invalid(t.grantInvalid);
		return privileged(event, data, t.selfAddMessage, (api) =>
			api.selfAdd(id, role)
		);
	},
	kind: async (event) => {
		const id = vaultId(event.params.id, event.locals.t);
		const t = event.locals.t.vaults.detail.access;
		const data = await event.request.formData();
		const kind = field(data, 'kind') as BookKind;
		const group = field(data, 'group_id').toLowerCase();
		if (!ADMIN_KINDS.includes(kind)) return invalid(t.kindInvalid);
		if (kind === 'group' && !isUUID(group)) return invalid(t.kindNeedsGroup);
		return privileged(event, data, t.kindMessage, (api) =>
			api.patchVault(id, { kind, groupId: kind === 'group' ? group : undefined })
		);
	},
	readOnly: async (event) => {
		const id = vaultId(event.params.id, event.locals.t);
		const t = event.locals.t.vaults.detail.access;
		const on = field(await event.request.formData(), 'read_only') === 'true';
		return act(event, on ? t.readOnlyOn : t.readOnlyOff, (api) => api.patchVault(id, { readOnly: on }));
	},
	/**
	 * Creates a restricted-folder rule (no `rule`) or replaces one (SPEC-ENTERPRISE §8.9, §15.1). The allow-list replaces
	 * the whole list; creating re-keys notes already under the prefix to opaque ids (§8.7). Step-up on create (§15.2);
	 * the server refuses a rule nobody active could still manage (`rule_lockout`). Never on a personal book (§7.2).
	 */
	folderSave: async (event) => {
		const id = vaultId(event.params.id, event.locals.t);
		const t = event.locals.t.vaults.detail.folders;
		const data = await event.request.formData();
		const ruleId = field(data, 'rule').toLowerCase();
		if (ruleId !== '' && !isUUID(ruleId)) return invalid(t.form.badACL);
		const prefix = normalizePrefix(field(data, 'prefix'));
		if (prefix === null) return invalid(ruleFormMessage('prefix', event.locals.t));
		const parsed = readACL(data);
		if ('error' in parsed) return invalid(ruleFormMessage(parsed.error, event.locals.t));
		const vault = await read(event, (api) => api.vault(id));
		if (vault.kind === 'personal') return invalid(t.personal);
		if (ruleId) {
			const rule = await findRule(event, id, ruleId);
			if (!rule) return invalid(t.form.gone);
		}
		return privileged(
			event,
			data,
			fmt(ruleId ? t.form.updated : t.form.created, { prefix }),
			(api) => api.putFolderRule(id, { id: ruleId || undefined, prefix, acl: parsed.acl }),
			// Only a create can meet a server without the write route; an edit's 404 is a rule that went away.
			{ notFound: ruleId ? t.form.gone : t.form.unsupported },
			noWriteRoute(t.form.unsupported)
		);
	},
	/** Deletes a rule: the notes stay and follow the book access again. Typed prefix; step-up (§15.2). */
	folderDelete: async (event) => {
		const id = vaultId(event.params.id, event.locals.t);
		const t = event.locals.t.vaults.detail.folders;
		const data = await event.request.formData();
		const ruleId = field(data, 'rule').toLowerCase();
		if (!isUUID(ruleId)) return invalid(t.form.gone);
		const rule = await findRule(event, id, ruleId);
		if (!rule) return invalid(t.form.gone);
		if (!confirmed(field(data, 'confirm'), rule.prefix)) return invalid(t.remove.typeError);
		return privileged(event, data, fmt(t.remove.message, { prefix: rule.prefix }), (api) => api.deleteFolderRule(id, ruleId), {
			notFound: t.form.unsupported
		}, noWriteRoute(t.form.unsupported));
	},
	/**
	 * Adds a manager (write level) to a rule of a group or org book whose managers all left (§8.2): step-up, audited,
	 * and the server tells the remaining allow-list and the book Admins.
	 */
	folderManager: async (event) => {
		const id = vaultId(event.params.id, event.locals.t);
		const t = event.locals.t.vaults.detail.folders;
		const data = await event.request.formData();
		const ruleId = field(data, 'rule').toLowerCase();
		const kind = field(data, 'subject_kind');
		const subject = field(data, 'subject_id').toLowerCase();
		if (!isUUID(ruleId)) return invalid(t.form.gone);
		if ((kind !== 'user' && kind !== 'group') || !isUUID(subject)) return invalid(t.form.badACL);
		const vault = await read(event, (api) => api.vault(id));
		if (vault.kind !== 'group' && vault.kind !== 'org') return invalid(t.manager.onlyShared);
		const rule = await findRule(event, id, ruleId);
		if (!rule) return invalid(t.form.gone);
		return privileged(event, data, fmt(t.manager.message, { prefix: rule.prefix }), (api) =>
			api.addFolderManager(id, ruleId, { kind, id: subject }), { notFound: t.form.unsupported }, noWriteRoute(t.form.unsupported)
		);
	},
	/** Deletes notes, roles, members, invites, federation links and the directory. The slug is checked here too. */
	delete: async (event) => {
		const id = vaultId(event.params.id, event.locals.t);
		const t = event.locals.t.vaults.detail;
		const vault = await read(event, (api) => api.vault(id));
		const data = await event.request.formData();
		if (!confirmed(field(data, 'confirm'), vault.slug)) {
			return invalid(t.delete.typeError);
		}
		const result = await privileged(event, data, fmt(t.delete.message, { slug: vault.slug }), (api) => api.deleteVault(id));
		if ('ok' in result && result.ok) redirect(303, `/cofres?apagado=${encodeURIComponent(vault.slug)}`);
		return result;
	},
	revokeInvite: async (event) => {
		vaultId(event.params.id, event.locals.t);
		const t = event.locals.t.vaults.detail.revokeInvite;
		const invite = field(await event.request.formData(), 'invite');
		if (!isInviteId(invite)) return invalid(t.invalid);
		return act(event, t.message, (api) => api.revokeInvite(invite));
	},
	/** The local vault stays; the link row is kept as revoked. The slug is the typed confirmation, checked here too. */
	revokeFederation: async (event) => {
		const id = vaultId(event.params.id, event.locals.t);
		const t = event.locals.t.vaults.detail;
		const data = await event.request.formData();
		const fid = field(data, 'federation').toLowerCase();
		if (!isUUID(fid)) return invalid(t.revokeFederation.invalid);
		const [vault, page] = await read(event, (api) => Promise.all([api.vault(id), api.federations({ vault: id, limit: 200 })]));
		const fed = page.items.find((f) => f.id === fid);
		if (!fed) return invalid(t.revokeFederation.notFound);
		if (!confirmed(field(data, 'confirm'), vault.slug)) {
			return invalid(t.revokeFederation.typeError);
		}
		return privileged(event, data, fmt(t.revokeFederation.message, { peer: fed.peerUrl }), (api) => api.revokeFederation(fid));
	}
};
