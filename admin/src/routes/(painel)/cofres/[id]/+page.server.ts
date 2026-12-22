import { error, fail, redirect } from '@sveltejs/kit';
import { type AdminError, isInviteId, isUUID } from '#lib/admin.ts';
import { fmt } from '#lib/i18n/format.ts';
import type { Bundle } from '#lib/i18n/index.ts';
import { type Context, act, field, invalid, privileged, read, readOptional } from '#lib/server/api.ts';
import { nameRows } from '#lib/server/audit.ts';
import { hasMemberWrites } from '#lib/members.ts';
import { putMember, removeMember, selfOf } from '#lib/server/members.ts';
import { BOOK_KINDS, type BookKind } from '#lib/enterprise.ts';
import {
	folderStateOf,
	folderWrites,
	isMirror,
	normalizePrefix,
	readACL,
	type FolderState,
	type FolderWrites,
	type RuleFormError
} from '#lib/folders.ts';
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

/** A rule of this book by id, from the admin list: a rule the server does not list (gone, personal book) is refused. */
async function findRule(event: Context, vault: string, rule: string) {
	const rules = await read(event, (api) => api.folderRules(vault));
	return rules?.find((r) => r.id === rule) ?? null;
}

/** The sentence for a book whose rules the panel only shows (personal, standard, mirror). */
function readOnlyMessage(w: Exclude<FolderWrites, 'ok'>, t: Bundle): string {
	const m = t.vaults.detail.folders;
	return w === 'personal' ? m.personal : m.readOnly[w];
}

/**
 * Reads the book before a rule write: only group and org books take admin writes. A personal, standard or mirror
 * book is a read-only state (`readOnly`), refused here before the API is asked.
 */
async function writableBook(event: Context, vault: string): Promise<{ ok: true } | { refused: ReturnType<typeof invalid> }> {
	const v = await read(event, (api) => api.vault(vault));
	const w = folderWrites(v.kind, isMirror(v));
	if (w !== 'ok') return { refused: invalid(readOnlyMessage(w, event.locals.t), { readOnly: w }) };
	return { ok: true };
}

/**
 * The server's answers to a rule write that are read-only states or an older server, not errors (admin-v1.yaml):
 * - `409 book_kind`: a standard book (its kind changed since the page loaded);
 * - `403 mirror_read_only`: the book became a one-way mirror;
 * - `404`: a personal book and a server without the write routes both answer `{"error":"not_found"}`, so the body
 *   alone cannot tell them apart. A 404 with another code (or none) is an older server; a `not_found` reads the book
 *   again: personal is the read-only state (§7.1), anything else is "not supported yet";
 * - `405`: an older server.
 * `403 reauth_required` (re-auth flow), `403 session_required` (DELETE and `/managers` need a person's lps_ session),
 * `folder_denied`, `rule_has_managers` and the rest fall through to the shared mapping.
 */
function folderRefusal(event: Context, vault: string) {
	const m = event.locals.t.vaults.detail.folders;
	return async (e: AdminError) => {
		const code = e.details.code;
		if (e.status === 409 && code === 'book_kind') return fail(409, { ok: false as const, message: m.readOnly.standard, readOnly: 'standard' });
		if (e.status === 403 && code === 'mirror_read_only') return fail(403, { ok: false as const, message: m.readOnly.mirror, readOnly: 'mirror' });
		if (e.status === 404 && code === 'not_found') {
			const now = await readOptional(event, (api) => api.vault(vault));
			if (now?.kind === 'personal') return fail(404, { ok: false as const, message: m.personal, readOnly: 'personal' });
		}
		if (e.status === 404 || e.status === 405) return fail(e.status, { ok: false as const, message: m.form.unsupported });
		return undefined;
	};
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
		readOptional(event, async (api) => nameRows(api, (await api.audit({ vault: id, limit: 12 })).entries))
	]);
	// Enterprise (SPEC-ENTERPRISE §5–§7): only once an organization exists (the vault then carries `kind`). A personal
	// book shows metadata only: no grants, no self-add, no kind change (§7.2).
	const enterprise = vault.kind !== null;
	const personal = vault.kind === 'personal';
	// People and roles (SPEC-ADMIN §2.11): how each person gets in, and which accounts are disabled. Only a server with
	// the member writes needs them; without the matrix the list still shows the direct members.
	const people = hasMemberWrites(members.roles) && !personal;
	const [grants, groups, folders, matrix, disabled] = await Promise.all([
		enterprise && !personal ? readOptional(event, (api) => api.grants(id)) : Promise.resolve(null),
		enterprise && !personal ? readOptional(event, (api) => api.groups()) : Promise.resolve(null),
		personal ? Promise.resolve<FolderState>({ state: 'personal' }) : loadFolders(event, id),
		people ? readOptional(event, (api) => api.accessMatrix({ vault: id })) : Promise.resolve(null),
		people ? readOptional(event, (api) => api.users({ state: 'disabled', limit: 200 })) : Promise.resolve(null)
	]);
	const direct = new Set(members.members.map((m) => m.user.id));
	const indirect = (matrix ?? []).some((r) => !direct.has(r.user));
	const known = indirect ? await readOptional(event, (api) => api.users({ limit: 200 })) : null;
	return {
		enterprise: enterprise ? { grants, grantsFailed: grants === null && !personal, groups: groups ?? [] } : null,
		matrix,
		names: (known?.items ?? []).map((u): [string, string] => [u.id, u.username]),
		disabled: (disabled?.items ?? []).map((u) => u.id),
		self: selfOf(event),
		folders,
		vault,
		federations: federations.items,
		members: members.members,
		roles: members.roles,
		invites: invites?.items ?? null,
		activity
	};
};

const ADMIN_KINDS: readonly BookKind[] = BOOK_KINDS.filter((k) => k !== 'personal');

export const actions: Actions = {
	/** Adds a person or changes their role (SPEC-ADMIN §2.11). */
	member: async (event) => {
		const id = vaultId(event.params.id, event.locals.t);
		const data = await event.request.formData();
		return putMember(event, data, id, field(data, 'user').toLowerCase());
	},
	removeMember: async (event) => {
		const id = vaultId(event.params.id, event.locals.t);
		const data = await event.request.formData();
		return removeMember(event, data, id, field(data, 'user').toLowerCase());
	},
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
	 * Creates a restricted-folder rule (SPEC-ENTERPRISE §8.9, §15.1). Creating re-keys notes already under the prefix to
	 * opaque ids (§8.7). Step-up (§15.2); the server refuses a rule nobody active could still manage (`rule_lockout`).
	 * Group and org books only. The panel never edits a rule: the admin route only creates (`409 rule_update_refused`
	 * for any id), and the book's own managers change the allow-list through the app.
	 */
	folderSave: async (event) => {
		const id = vaultId(event.params.id, event.locals.t);
		const t = event.locals.t.vaults.detail.folders;
		const data = await event.request.formData();
		if (field(data, 'rule') !== '') return invalid(event.locals.t.errors.codes.rule_update_refused);
		const prefix = normalizePrefix(field(data, 'prefix'));
		if (prefix === null) return invalid(ruleFormMessage('prefix', event.locals.t));
		const parsed = readACL(data);
		if ('error' in parsed) return invalid(ruleFormMessage(parsed.error, event.locals.t));
		const book = await writableBook(event, id);
		if ('refused' in book) return book.refused;
		return privileged(
			event,
			data,
			fmt(t.form.created, { prefix }),
			(api) => api.putFolderRule(id, { prefix, acl: parsed.acl }),
			{},
			folderRefusal(event, id)
		);
	},
	/** Deletes a rule: the notes stay and follow the book access again. Typed prefix; step-up (§15.2). */
	folderDelete: async (event) => {
		const id = vaultId(event.params.id, event.locals.t);
		const t = event.locals.t.vaults.detail.folders;
		const data = await event.request.formData();
		const ruleId = field(data, 'rule').toLowerCase();
		if (!isUUID(ruleId)) return invalid(t.form.gone);
		const book = await writableBook(event, id);
		if ('refused' in book) return book.refused;
		const rule = await findRule(event, id, ruleId);
		if (!rule) return invalid(t.form.gone);
		if (!confirmed(field(data, 'confirm'), rule.prefix)) return invalid(t.remove.typeError);
		return privileged(event, data, fmt(t.remove.message, { prefix: rule.prefix }), (api) => api.deleteFolderRule(id, ruleId), {},
			folderRefusal(event, id));
	},
	/**
	 * Adds a manager (write level) to a rule of a group or org book whose managers all left (§8.2): step-up, audited,
	 * and the server tells the remaining allow-list and the book Admins. Needs a person's session (`session_required`);
	 * `rule_has_managers` while any manager is still active.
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
		const book = await writableBook(event, id);
		if ('refused' in book) return book.refused;
		const rule = await findRule(event, id, ruleId);
		if (!rule) return invalid(t.form.gone);
		// Body {subject_kind: user|group, subject_id} (admin-v1.yaml addVaultFolderManager).
		return privileged(event, data, fmt(t.manager.message, { prefix: rule.prefix }), (api) =>
			api.addFolderManager(id, ruleId, { kind, id: subject }), {}, folderRefusal(event, id)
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
