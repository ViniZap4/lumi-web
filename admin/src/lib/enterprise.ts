/**
 * Shapes of the enterprise admin routes (docs/SPEC-ENTERPRISE.md §15.1, server/internal/admin/enterprise.go) and their
 * decoders. Like admin.ts, every field is checked, so a changed contract fails loudly (AdminError "invalidResponse").
 * Nothing here carries note content, titles or paths: the server never sends them on these routes (§7.1).
 */

export type OrgRole = 'owner' | 'admin' | 'member' | 'guest';
export type GroupRole = 'owner' | 'maintainer' | 'member';
export type BookKind = 'standard' | 'personal' | 'group' | 'org';
export type AccessLevel = 'admin' | 'edit' | 'comment' | 'read';
export type GrantSubject = 'group' | 'org';

export const ORG_ROLES: readonly OrgRole[] = ['owner', 'admin', 'member', 'guest'];
export const GROUP_ROLES: readonly GroupRole[] = ['owner', 'maintainer', 'member'];
export const BOOK_KINDS: readonly BookKind[] = ['standard', 'personal', 'group', 'org'];
export const ACCESS_LEVELS: readonly AccessLevel[] = ['admin', 'edit', 'comment', 'read'];

/** Group slugs (SPEC-ENTERPRISE §4.1). */
export const GROUP_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
/** Organization slugs follow the same shape. */
export const ORG_SLUG_RE = GROUP_SLUG_RE;

/** Retention bounds of the create form (§3.1, §16.2). */
export const RETENTION_MIN = 30;
export const RETENTION_MAX = 3650;
export const RETENTION_DEFAULT = 365;

/** Group depth cap (§4.2). */
export const MAX_GROUP_DEPTH = 5;

export interface Org {
	readonly id: string;
	readonly name: string;
	readonly slug: string;
	readonly defaultRole: 'member' | 'guest';
	readonly auditRetentionDays: number;
	readonly createdAt: string;
}

export interface OrgMember {
	readonly userId: string;
	readonly username: string;
	readonly displayName: string;
	readonly role: OrgRole;
}

export interface Group {
	readonly id: string;
	readonly slug: string;
	readonly name: string;
	readonly parentId: string | null;
	readonly depth: number;
	readonly description: string;
	readonly members: number;
	readonly createdAt: string;
}

export interface GroupNode {
	readonly id: string;
	readonly slug: string;
	readonly name: string;
	readonly depth: number;
	readonly members: number;
	readonly children: readonly GroupNode[];
}

export interface GroupMember {
	readonly userId: string;
	readonly username: string;
	readonly displayName: string;
	readonly role: GroupRole;
	readonly manual: boolean;
	/** The identity provider that manages this membership (SPEC-ENTERPRISE §10.4), or null. */
	readonly idp: string | null;
	readonly addedAt: string;
}

export interface UserGroup extends Group {
	readonly myRole: GroupRole;
}

export interface Grant {
	readonly id: string;
	readonly subjectKind: GrantSubject | 'remote_group';
	readonly subjectId: string | null;
	readonly roleId: string;
	readonly role: string;
	readonly noInherit: boolean;
	readonly createdAt: string;
	readonly group: { readonly slug: string; readonly name: string } | null;
}

/**
 * A restricted folder's subject (SPEC-ENTERPRISE §8): a person, a group or the whole organization; `remote_user` and
 * `remote_group` (`name@peer`, E6 §14.3) come only from a trusted server and are shown, never edited here.
 */
export type FolderSubject = 'user' | 'group' | 'org' | 'remote_user' | 'remote_group';
/** The kinds the panel's rule form writes (the PUT body of §8.9). */
export type LocalFolderSubject = 'user' | 'group' | 'org';
export type FolderLevel = 'read' | 'write';

export interface FolderACL {
	readonly subjectKind: FolderSubject;
	readonly subjectId: string | null;
	/** `name@peer` for the remote kinds; null otherwise. */
	readonly subjectRef: string | null;
	readonly level: FolderLevel;
}

/** PUT …/folders answer: the normalised prefix and how many notes were re-keyed to opaque ids (§8.7). */
export interface FolderRuleSaved {
	readonly id: string;
	readonly prefix: string;
	readonly rekeyed: number;
}

/**
 * A restricted folder as the admin API shows it (§8.9): the prefix, who may enter and how many notes it holds. Never a
 * note path below the prefix.
 */
export interface FolderRule {
	readonly id: string;
	readonly prefix: string;
	readonly notes: number;
	readonly acl: readonly FolderACL[];
}

export interface MatrixRow {
	readonly user: string;
	readonly vault: string;
	readonly level: AccessLevel;
	readonly via: readonly string[];
	readonly ceilings: readonly string[];
}

// ---- tiny validators (same rules as admin.ts) ----------------------------------------------

class Shape extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function object(v: unknown): Record<string, unknown> {
	if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Shape('object');
	return v as Record<string, unknown>;
}
function str(v: unknown): string {
	if (typeof v !== 'string') throw new Shape('string');
	return v;
}
function strOr(v: unknown, fallback: string): string {
	return v === null || v === undefined ? fallback : str(v);
}
function int(v: unknown): number {
	if (typeof v !== 'number' || !Number.isSafeInteger(v)) throw new Shape('int');
	return v;
}
function bool(v: unknown): boolean {
	if (typeof v !== 'boolean') throw new Shape('bool');
	return v;
}
function uuid(v: unknown): string {
	const s = str(v);
	if (!UUID.test(s)) throw new Shape('uuid');
	return s.toLowerCase();
}
function uuidOrNull(v: unknown): string | null {
	return v === null || v === undefined ? null : uuid(v);
}
function oneOf<T extends string>(v: unknown, values: readonly T[]): T {
	const s = str(v);
	if (!(values as readonly string[]).includes(s)) throw new Shape('enum');
	return s as T;
}
function list<T>(v: unknown, item: (raw: unknown) => T): T[] {
	if (!Array.isArray(v)) throw new Shape('array');
	return v.map(item);
}
function strings(v: unknown): string[] {
	return v === null || v === undefined ? [] : list(v, str);
}
/** `{"items": [...]}` without paging. */
export function items<T>(raw: unknown, item: (raw: unknown) => T): T[] {
	return list(object(raw).items, item);
}

// ---- decoders ------------------------------------------------------------------------------

export function decodeOrg(raw: unknown): Org {
	const o = object(raw);
	return {
		id: uuid(o.id),
		name: str(o.name),
		slug: str(o.slug),
		defaultRole: oneOf(o.default_role, ['member', 'guest'] as const),
		auditRetentionDays: int(o.audit_retention_days),
		createdAt: str(o.created_at)
	};
}

export function decodeOrgMember(raw: unknown): OrgMember {
	const o = object(raw);
	return {
		userId: uuid(o.user_id),
		username: str(o.username),
		displayName: strOr(o.display_name, ''),
		role: oneOf(o.role, ORG_ROLES)
	};
}

export function decodeGroup(raw: unknown): Group {
	const o = object(raw);
	return {
		id: uuid(o.id),
		slug: str(o.slug),
		name: str(o.name),
		parentId: uuidOrNull(o.parent_id),
		depth: int(o.depth),
		description: strOr(o.description, ''),
		members: int(o.members),
		createdAt: str(o.created_at)
	};
}

export function decodeGroupNode(raw: unknown, level = 1): GroupNode {
	if (level > MAX_GROUP_DEPTH + 1) throw new Shape('depth');
	const o = object(raw);
	return {
		id: uuid(o.id),
		slug: str(o.slug),
		name: str(o.name),
		depth: int(o.depth),
		members: int(o.members),
		children: list(o.children ?? [], (c) => decodeGroupNode(c, level + 1))
	};
}

export function decodeTree(raw: unknown): GroupNode[] {
	return list(object(raw).roots, (r) => decodeGroupNode(r));
}

export function decodeGroupMember(raw: unknown): GroupMember {
	const o = object(raw);
	const idp = o.idp;
	return {
		userId: uuid(o.user_id),
		username: str(o.username),
		displayName: strOr(o.display_name, ''),
		role: oneOf(o.role, GROUP_ROLES),
		manual: o.manual === undefined ? true : bool(o.manual),
		idp: idp === null || idp === undefined || idp === '' ? null : str(idp),
		addedAt: str(o.added_at)
	};
}

export function decodeUserGroup(raw: unknown): UserGroup {
	const o = object(raw);
	return { ...decodeGroup(o), myRole: oneOf(o.my_role, GROUP_ROLES) };
}

export function decodeGrant(raw: unknown): Grant {
	const o = object(raw);
	const g = o.group === null || o.group === undefined ? null : object(o.group);
	return {
		id: uuid(o.id),
		subjectKind: oneOf(o.subject_kind, ['group', 'org', 'remote_group'] as const),
		subjectId: uuidOrNull(o.subject_id),
		roleId: uuid(o.role_id),
		role: str(o.role),
		noInherit: bool(o.no_inherit),
		createdAt: str(o.created_at),
		group: g ? { slug: str(g.slug), name: str(g.name) } : null
	};
}

function decodeFolderACL(raw: unknown): FolderACL {
	const o = object(raw);
	const subjectKind = oneOf(o.subject_kind, ['user', 'group', 'org', 'remote_user', 'remote_group'] as const);
	const level = oneOf(o.level, ['read', 'write'] as const);
	if (subjectKind === 'remote_user' || subjectKind === 'remote_group') {
		const ref = str(o.subject_ref);
		if (!/^[^\s@]{1,128}@\S{1,512}$/.test(ref)) throw new Shape('subject_ref');
		return { subjectKind, subjectId: null, subjectRef: ref, level };
	}
	const subjectId = uuidOrNull(o.subject_id);
	if (subjectKind !== 'org' && subjectId === null) throw new Shape('subject_id');
	return { subjectKind, subjectId: subjectKind === 'org' ? null : subjectId, subjectRef: null, level };
}

export function decodeFolderRuleSaved(raw: unknown): FolderRuleSaved {
	const o = object(raw);
	return { id: uuid(o.id), prefix: str(o.prefix), rekeyed: int(o.rekeyed) };
}

/** GET /vaults/{id}/folders → { rules: [...] }, sorted by prefix for reading. */
export function decodeFolderRules(raw: unknown): FolderRule[] {
	const o = object(raw);
	return list(o.rules, (r) => {
		const x = object(r);
		return { id: uuid(x.id), prefix: str(x.prefix), notes: int(x.notes), acl: list(x.acl, decodeFolderACL) };
	}).sort((a, b) => a.prefix.localeCompare(b.prefix));
}

/** The server sends `user`/`vault` (enterprise.go); ADMIN.md once wrote `user_id`/`vault_id`: both are read. */
export function decodeMatrixRow(raw: unknown): MatrixRow {
	const o = object(raw);
	return {
		user: uuid(o.user ?? o.user_id),
		vault: uuid(o.vault ?? o.vault_id),
		level: oneOf(o.level, ACCESS_LEVELS),
		via: strings(o.via),
		ceilings: strings(o.ceilings)
	};
}

// ---- helpers for pages ---------------------------------------------------------------------

/** Depth-first rows of the tree, with each node's level (for an indented list) and its subtree ids. */
export function flattenTree(roots: readonly GroupNode[]): { node: GroupNode; level: number }[] {
	const out: { node: GroupNode; level: number }[] = [];
	const walk = (n: GroupNode, level: number) => {
		out.push({ node: n, level });
		for (const c of n.children) walk(c, level + 1);
	};
	for (const r of roots) walk(r, 1);
	return out;
}

/** Ids of a node and every descendant: never valid as a new parent of that node (a cycle, §4.2). */
export function subtreeIds(roots: readonly GroupNode[], id: string): Set<string> {
	const found = flattenTree(roots).find((r) => r.node.id === id)?.node;
	const out = new Set<string>();
	const walk = (n: GroupNode) => {
		out.add(n.id);
		n.children.forEach(walk);
	};
	if (found) walk(found);
	return out;
}

/** Height of a subtree (a leaf is 1). */
export function subtreeHeight(n: GroupNode): number {
	return 1 + Math.max(0, ...n.children.map(subtreeHeight));
}

/**
 * Parents a group may move under: not itself or a descendant, and `depth(parent) + height(subtree) ≤ 5` (§4.2).
 * The server checks again; this only keeps impossible choices out of the picker.
 */
export function parentChoices(roots: readonly GroupNode[], id: string): GroupNode[] {
	const flat = flattenTree(roots);
	const me = flat.find((r) => r.node.id === id)?.node;
	if (!me) return [];
	const banned = subtreeIds(roots, id);
	const h = subtreeHeight(me);
	return flat.filter((r) => !banned.has(r.node.id) && r.level + h <= MAX_GROUP_DEPTH).map((r) => r.node);
}

/** One CSV cell (RFC 4180), with formula injection neutralised for spreadsheet apps. */
export function csvCell(value: string): string {
	let v = value;
	// Spreadsheets ignore leading whitespace before a formula, so `  =x` is as live as `=x`.
	if (/^[\s]*[=+\-@]/.test(v) || /^[\t\r]/.test(v)) v = `'${v}`;
	return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function matrixCsv(
	rows: readonly MatrixRow[],
	userName: (id: string) => string,
	vaultName: (id: string) => string,
	header: readonly string[]
): string {
	const lines = [header.map(csvCell).join(',')];
	for (const r of rows) {
		lines.push(
			[userName(r.user), r.user, vaultName(r.vault), r.vault, r.level, r.via.join(' '), r.ceilings.join(' ')]
				.map(csvCell)
				.join(',')
		);
	}
	return lines.join('\r\n') + '\r\n';
}

/** Owners typed as usernames (or ids), separated by commas, semicolons or spaces; at most 20, no repeats. */
export function ownerList(raw: string): string[] {
	return [...new Set(raw.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))].slice(0, 20);
}

// ---- E2 / E4 routes (built in parallel: decoded leniently, behind a 404 feature check) -----------

export interface Provider {
	readonly id: string;
	readonly slug: string;
	readonly name: string;
	readonly kind: string;
	readonly issuer: string;
	readonly enabled: boolean;
	/** Whether a client secret is stored; the secret itself never leaves the server (§9.8). */
	readonly secretSet: boolean;
}

/** GET /providers (SPEC-ENTERPRISE §15.1): `{"items": [...]}` or a bare array. Unknown fields are ignored. */
export function decodeProviders(raw: unknown): Provider[] {
	const arr = Array.isArray(raw) ? raw : list(object(raw).items ?? object(raw).providers, (x) => x);
	return arr.map((x) => {
		const o = object(x);
		return {
			id: uuid(o.id),
			slug: strOr(o.slug, ''),
			name: strOr(o.display_name ?? o.name, ''),
			kind: strOr(o.kind, 'oidc'),
			issuer: strOr(o.issuer, ''),
			enabled: o.enabled === true,
			secretSet: o.client_secret_set === true || o.has_secret === true || o.secret_set === true
		};
	});
}

/** The values PUT /policies/{key} accepts for the keys the `politicas` page edits (internal/sso/admin.go SetPolicy). */
export const REGISTRATION = ['open', 'invite-only'] as const;
export const PASSWORD_LOGIN = ['enabled', 'admin_only', 'disabled'] as const;
export const POLICY_VALUES = { registration: REGISTRATION, password_login: PASSWORD_LOGIN } as const;
export type PolicyKey = keyof typeof POLICY_VALUES;

export interface Policies {
	/** Who may create an account; null on a server from before the panel could change it. */
	readonly registration: { readonly value: (typeof REGISTRATION)[number]; readonly source: 'panel' | 'env' } | null;
	readonly passwordLogin: (typeof PASSWORD_LOGIN)[number];
	/** A Go duration, e.g. `12h0m0s`. */
	readonly ssoSessionTtl: string;
}

/** GET /policies (and the answer of PUT /policies/{key}): one flat object. There is no `mfa` policy on the server. */
export function decodePolicies(raw: unknown): Policies {
	const o = object(raw);
	return {
		registration:
			o.registration === undefined
				? null
				: { value: oneOf(o.registration, REGISTRATION), source: oneOf(o.registration_source, ['panel', 'env'] as const) },
		passwordLogin: oneOf(o.password_login, PASSWORD_LOGIN),
		ssoSessionTtl: str(o.sso_session_ttl)
	};
}

/** `12h0m0s` → `12h`, `1h30m0s` → `1h30m`: a Go duration without its empty tail. */
export function shortDuration(d: string): string {
	return d.replace(/(?<=[hm])0s$/, '').replace(/(?<=h)0m$/, '');
}
