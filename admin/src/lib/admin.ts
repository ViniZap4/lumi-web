/**
 * Client for the lumi-server admin API (server/docs/ADMIN.md). It runs only in the panel's Node process: the
 * browser never talks to the admin listener and never sees the token. Responses are validated field by field, so a
 * changed contract fails loudly here instead of rendering garbage.
 */

import { decodeRequests, type RequestPage, type RequestState } from './access-requests.ts';
import { fmt } from './i18n/format.ts';
import { type Bundle, pt } from './i18n/index.ts';
import {
	type AccessLevel,
	type BookKind,
	type Grant,
	type Group,
	type GroupMember,
	type GroupNode,
	type FolderRule,
	type FolderRuleSaved,
	type LocalFolderSubject,
	type FolderLevel,
	type MatrixRow,
	type Org,
	type OrgMember,
	type OrgRole,
	type GroupRole,
	type UserGroup,
	ACCESS_LEVELS,
	BOOK_KINDS,
	decodeFolderRules,
	decodeFolderRuleSaved,
	decodeGrant,
	decodeGroup,
	decodeGroupMember,
	decodeMatrixRow,
	decodeOrg,
	decodeOrgMember,
	decodeTree,
	decodeUserGroup,
	items
} from './enterprise.ts';
import { decodeHealth, decodeTrust, decodeTrustList, type LinkHealth, type Trust, type TrustLevel, type TrustList } from './trust.ts';
import { decodeWebhookList, decodeWebhookStats, type AdminWebhook, type WebhookAction, type WebhookStatus, type WebhookStats } from './webhooks.ts';

export type UserState = 'active' | 'disabled' | 'locked';
export type TokenState = 'active' | 'expired' | 'revoked';
export type FederationStatus = 'active' | 'revoked' | 'severed';
export type FederationRole = 'home' | 'follower';
export type FederationMode = 'replica' | 'mirror';
/** `exchange`: a trusted backend acting for the person (SPEC-ENTERPRISE §9.12). `unknown`: a kind this panel does not know. */
export const SESSION_CLIENTS = ['web', 'tui', 'apple', 'cli', 'exchange', 'unknown'] as const;
export type SessionClient = (typeof SESSION_CLIENTS)[number];
export type InviteState = 'active' | 'expired' | 'revoked' | 'exhausted';

/** "token": an lpa_ token made in the terminal; "session": an lps_ session from a username + password login. */
export type CredentialKind = 'token' | 'session';

export interface TokenRef {
	readonly id: string;
	readonly name: string;
	readonly expiresAt: string;
	readonly kind: CredentialKind;
	/** The signed-in user of a session; null for a token. */
	readonly user: Ref | null;
}

/** What confirms revoking a credential: a session's username, a token's name. */
export function credentialLabel(t: Pick<AdminToken, 'kind' | 'name' | 'user'>): string {
	return t.kind === 'session' && t.user ? t.user.username : t.name;
}

/** POST /session: the lps_ token (kept by the panel's server, never sent to the browser) and what it is. */
export interface AdminLogin {
	readonly token: string;
	readonly ref: TokenRef;
}

export interface AdminStatus {
	readonly version: string;
	readonly schemaVersion: number;
	readonly schemaDirty: boolean;
	readonly pendingMigrations: number;
	readonly users: number;
	readonly sessions: number;
	readonly vaults: number;
	readonly notes: number;
	readonly federations: number;
	readonly feedConnections: number;
	readonly wsConnections: number;
	readonly startedAt: string;
	readonly token: TokenRef;
	/** Round trip of a trivial query, in milliseconds. */
	readonly dbLatencyMs: number;
	readonly usersDisabled: number;
	readonly usersLocked: number;
	readonly crdtBytes: number;
	readonly logins24h: number;
	readonly loginFailures24h: number;
	readonly invitesActive: number;
	readonly goVersion: string;
}

export interface AdminUser {
	readonly id: string;
	readonly username: string;
	readonly displayName: string;
	readonly state: UserState;
	readonly disabledAt: string | null;
	readonly failedLogins: number;
	readonly lockedUntil: string | null;
	readonly sessions: number;
	readonly ownedVaults: number;
	readonly vaults: number;
	readonly createdAt: string;
	/** Newest auth.login in the audit log. */
	readonly lastLoginAt: string | null;
	/** Newest use of any live session. */
	readonly lastSeenAt: string | null;
	/** May sign in to this panel with the account's password (users.server_admin). */
	readonly serverAdmin: boolean;
	/** Only from GET /users/{id}. */
	readonly ownedVaultIds: readonly string[] | null;
}

export interface AdminSession {
	/** SHA-256 hex of the stored token: names the session, can't authenticate. */
	readonly id: string;
	readonly userId: string;
	readonly username: string;
	readonly createdAt: string;
	readonly lastUsedAt: string;
	readonly expiresAt: string;
	/** The client kind the session was issued to. */
	readonly client: SessionClient;
}

export interface AdminVault {
	readonly id: string;
	readonly slug: string;
	readonly name: string;
	readonly owner: { readonly id: string; readonly username: string };
	readonly members: number;
	readonly federatedMembers: number;
	readonly notes: number;
	readonly crdtBytes: number;
	readonly federation: {
		readonly role: FederationRole;
		readonly activeLinks: number;
		readonly mode: FederationMode;
		/** A link carries the owner's publish consent. */
		readonly publish: boolean;
	} | null;
	readonly createdAt: string;
	/** The vault's change sequence (vault_heads.seq). */
	readonly headSeq: number;
	readonly lastChangeAt: string | null;
	readonly invitesActive: number;
	/** Present only once an organization exists (SPEC-ENTERPRISE §2): null otherwise. */
	readonly kind: BookKind | null;
	readonly group: { readonly id: string; readonly slug: string; readonly name: string } | null;
	readonly readOnly: boolean | null;
}

export interface Ref {
	readonly id: string;
	readonly username: string;
}

export interface VaultMember {
	readonly user: Ref;
	readonly displayName: string;
	readonly role: { readonly id: string; readonly name: string };
	readonly owner: boolean;
	readonly joinedAt: string;
}

export interface VaultRole {
	readonly id: string;
	readonly name: string;
	readonly seed: boolean;
	readonly members: number;
	/** What the role allows, and whether it manages (SPEC-ADMIN §2.11); null on a server without the member writes. */
	readonly level: ReachLevel | null;
	readonly sensitive: boolean | null;
}

/** A resulting level (SPEC-ENTERPRISE §6.6), `none` included. */
export type ReachLevel = AccessLevel | 'none';
export const REACH_LEVELS: readonly ReachLevel[] = [...ACCESS_LEVELS, 'none'];

export type UnmanagedReason = 'personal' | 'mirror' | 'federated';

/** One book a person reaches (SPEC-ADMIN §2.11, GET /users/{id}/books). */
export interface UserBook {
	readonly vault: { readonly id: string; readonly slug: string; readonly name: string; readonly kind: BookKind };
	readonly owner: boolean;
	readonly level: ReachLevel;
	readonly ceilings: readonly string[];
	readonly direct: { readonly id: string; readonly name: string } | null;
	readonly groups: readonly {
		readonly group: { readonly id: string; readonly slug: string; readonly name: string };
		readonly role: { readonly id: string; readonly name: string };
		readonly inherited: boolean;
	}[];
	readonly org: { readonly id: string; readonly name: string } | null;
	/** Why the member writes refuse this book; null when they accept it. */
	readonly unmanaged: UnmanagedReason | null;
}

export interface UserBooks {
	readonly items: readonly UserBook[];
	readonly next: string | null;
}

export interface VaultMembers {
	readonly members: readonly VaultMember[];
	readonly roles: readonly VaultRole[];
}

export interface AdminInvite {
	/** SHA-256 hex of the invite token: names the invite, can't be used to join. */
	readonly id: string;
	readonly vault: { readonly id: string; readonly slug: string; readonly name: string };
	readonly inviter: Ref;
	readonly role: { readonly id: string; readonly name: string };
	readonly emailHint: string | null;
	readonly maxUses: number;
	readonly useCount: number;
	readonly state: InviteState;
	readonly expiresAt: string;
	readonly createdAt: string;
	readonly revokedAt: string | null;
}

export interface AdminFederation {
	readonly id: string;
	readonly vault: { readonly id: string; readonly slug: string; readonly name: string };
	readonly role: FederationRole;
	readonly peerUrl: string;
	readonly jurisdiction: string | null;
	readonly status: FederationStatus;
	readonly lastAckedSeq: number;
	readonly controlSeq: number | null;
	readonly createdAt: string;
	readonly revokedAt: string | null;
	readonly mode: FederationMode;
	/** Home side: sequences the mirror hasn't confirmed. */
	readonly lagSeq: number;
	/** Home side of a mirror: deletions the mirror hasn't confirmed (LGPD erasure not yet arrived). */
	readonly pendingDeletes: number;
	readonly oldestPendingDeleteAt: string | null;
	readonly lastContactAt: string | null;
	readonly pausedAt: string | null;
	readonly promotedAt: string | null;
	readonly homeSeq: number;
	readonly violations24h: number;
	readonly divergent24h: number;
	/** Mirror side initial load; null when the server is not running or the link is not connected. */
	readonly backfill: { readonly active: boolean; readonly synced: number; readonly total: number } | null;
	readonly lastIntegrityAt: string | null;
}

export interface AdminToken {
	readonly id: string;
	readonly name: string;
	readonly state: TokenState;
	readonly createdAt: string;
	readonly lastUsedAt: string | null;
	readonly expiresAt: string;
	readonly revokedAt: string | null;
	readonly current: boolean;
	readonly kind: CredentialKind;
	readonly user: Ref | null;
}

export interface AuditEntry {
	readonly id: number;
	readonly createdAt: string;
	readonly action: string;
	readonly userId: string | null;
	readonly vaultId: string | null;
	readonly ip: string | null;
	readonly userAgent: string | null;
	readonly payload: unknown;
}

export interface Page<T> {
	readonly items: readonly T[];
	readonly more: boolean;
	readonly next: string | null;
}

export interface AuditPage {
	readonly entries: readonly AuditEntry[];
	readonly more: boolean;
	readonly next: string | null;
}

export interface PageOptions {
	readonly after?: string;
	readonly limit?: number;
}

export interface AuditQuery {
	readonly before?: number;
	readonly limit?: number;
	readonly scope?: 'all' | 'admin';
	readonly user?: string;
	readonly vault?: string;
	/** An exact action, or a prefix written as "auth.*". */
	readonly action?: string;
	/** RFC 3339; created_at >= since. */
	readonly since?: string;
	/** RFC 3339; created_at < until. */
	readonly until?: string;
}

export type UserStateFilter = UserState;

/** The ?action= shape the API accepts (ADMIN.md): an exact action or a "prefix.*". */
export function isAuditAction(value: string): boolean {
	return value.length <= 64 && /^[a-z_]+(\.[a-z_]+)*(\.\*)?$/.test(value);
}

// ---- errors -------------------------------------------------------------------

export type AdminErrorKind =
	| 'unauthorized'
	| 'notFound'
	| 'invalid'
	| 'conflict'
	| 'soleAdminVaults'
	| 'tooLarge'
	| 'rateLimited'
	| 'accountLocked'
	| 'server'
	| 'offline'
	| 'invalidResponse'
	| 'unexpectedStatus'
	/** 428: the action needs a fresh step-up (SPEC-ENTERPRISE §13.4, SPEC-ADMIN §7.3). */
	| 'stepUp'
	/** 403 session_required: the route needs a person's lps_ session, an lpa_ token can't (SPEC-ENTERPRISE §15.1). */
	| 'sessionRequired'
	/** Any other coded 403 (forbidden, read_only_book): refused, but the credential still works. */
	| 'forbidden'
	/** 422 org_required: the server has no organization yet. */
	| 'orgRequired'
	/** Other 422s (unknown_group, unknown_role). */
	| 'unprocessable';

export class AdminError extends Error {
	override readonly name = 'AdminError';
	constructor(
		readonly kind: AdminErrorKind,
		readonly status?: number,
		readonly details: {
			readonly detail?: string;
			readonly field?: string;
			readonly retryAfter?: number | null;
			readonly vaultIds?: readonly string[];
			/** The API's stable error code (`group_cycle`, `last_org_owner`, ...). */
			readonly code?: string;
			/** 401 mfa_required at POST /session: the single-use challenge for POST /session/mfa (kept server-side). */
			readonly mfaToken?: string;
			readonly methods?: readonly string[];
		} = {},
		options?: ErrorOptions
	) {
		super(status === undefined ? kind : `${kind} (${status})`, options);
	}
}

function retrySeconds(raw: string | null, body: Record<string, unknown> | null): number | null {
	const fromBody = body?.retry_after_s ?? body?.retry_after;
	if (typeof fromBody === 'number' && Number.isFinite(fromBody)) return clampRetry(fromBody);
	if (raw === null || raw.trim() === '') return null;
	const n = Number(raw.trim());
	return Number.isFinite(n) ? clampRetry(n) : null;
}

/** A lockout can last longer than the rate-limit clamp (up to a day). */
function lockSeconds(raw: string | null, body: Record<string, unknown> | null): number | null {
	const b = body?.retry_after;
	const n = typeof b === 'number' ? b : raw !== null && raw.trim() !== '' ? Number(raw.trim()) : NaN;
	return Number.isFinite(n) && n >= 0 ? Math.min(Math.ceil(n), 86400) : null;
}

/** "Account locked — try again in N min" (minutes rounded up, at least 1). */
export function lockedMessage(seconds: number | null | undefined, t: Bundle = pt): string {
	if (seconds == null) return t.errors.lockedLater;
	return fmt(t.errors.lockedIn, { min: Math.max(1, Math.ceil(seconds / 60)) });
}

function clampRetry(n: number): number {
	return Math.min(Math.max(Math.ceil(n), 0), 3600);
}

/** Maps the API's `{"error", "detail"?, "field"?}` bodies (ADMIN.md, Regras) onto an error kind. */
export function adminErrorFor(
	status: number,
	body: Record<string, unknown> | null,
	retryAfter: string | null
): AdminError {
	const code = typeof body?.error === 'string' ? body.error : undefined;
	const detail = typeof body?.detail === 'string' && body.detail ? body.detail : undefined;
	const field = typeof body?.field === 'string' && body.field ? body.field : undefined;
	// The API answers every bad token with the same 401. A bare 403 means the same here; a coded 403 from the enterprise
	// routes is a refusal that leaves the credential valid, so it must never sign the panel out.
	if (status === 401) {
		if (code === 'mfa_required' && typeof body?.mfa_token === 'string' && /^[\x21-\x7e]{1,512}$/.test(body.mfa_token)) {
			const methods = Array.isArray(body.methods) ? body.methods.filter((m): m is string => typeof m === 'string') : [];
			return new AdminError('unauthorized', status, { code, mfaToken: body.mfa_token, methods });
		}
		return new AdminError('unauthorized', status, code ? { code } : {});
	}
	if (status === 403) {
		if (code === 'session_required') return new AdminError('sessionRequired', status, { code, detail });
		if (code && code !== 'unauthorized') return new AdminError('forbidden', status, { code, detail });
		return new AdminError('unauthorized', status);
	}
	if (status === 428) return new AdminError('stepUp', status, { code, detail });
	if (status === 422) {
		if (code === 'org_required') return new AdminError('orgRequired', status, { code, detail });
		return new AdminError('unprocessable', status, { code, detail });
	}
	// The code stays so a caller can tell a refusal (`not_found`) from a route an older server lacks.
	if (status === 404) return new AdminError('notFound', status, code ? { code } : {});
	if (status === 400) return new AdminError('invalid', status, { detail, field });
	if (status === 409 && code === 'sole_admin_vaults') {
		const ids = Array.isArray(body?.vault_ids)
			? body.vault_ids.filter((v): v is string => typeof v === 'string' && isUUID(v))
			: [];
		return new AdminError('soleAdminVaults', status, { vaultIds: ids });
	}
	if (status === 409) return new AdminError('conflict', status, { detail, code });
	if (status === 413) return new AdminError('tooLarge', status);
	if (status === 429) {
		return new AdminError('rateLimited', status, { retryAfter: retrySeconds(retryAfter, body) });
	}
	// An archived book (SPEC-ADMIN §2.11) shares the status, not the meaning, of a locked account.
	if (status === 423 && code === 'vault_archived') return new AdminError('conflict', status, { detail, code });
	// Locked account, right password (POST /session): {"error":"account_locked","retry_after":<s>}.
	if (status === 423) return new AdminError('accountLocked', status, { retryAfter: lockSeconds(retryAfter, body) });
	if (status >= 500 && status <= 599) return new AdminError('server', status, { detail });
	return new AdminError('unexpectedStatus', status, { detail });
}

const CONFLICTS: [RegExp, keyof Bundle['errors']['conflicts']][] = [
	[/last_server_admin/, 'lastAdmin'],
	[/account is disabled/i, 'accountDisabled'],
	[/not an admin session/i, 'notSession'],
	[/username/i, 'username'],
	[/not active|already revoked|revoked/i, 'inactiveLink']
];

/** A sentence for an API failure in the request's language (pt-BR by default); `overrides` replace the message for a kind. */
export function adminErrorMessage(
	error: unknown,
	overrides: Partial<Record<AdminErrorKind, string>> = {},
	t: Bundle = pt
): string {
	const m = t.errors;
	if (!(error instanceof AdminError)) return m.unexpected;
	const own = overrides[error.kind];
	if (own) return own;
	switch (error.kind) {
		case 'unauthorized':
			return m.unauthorized;
		case 'notFound':
			return m.notFound;
		case 'invalid': {
			const f = error.details.field;
			if (f && f in m.field) return m.field[f as keyof typeof m.field];
			return error.details.detail ? fmt(m.refusedWith, { detail: error.details.detail }) : m.refused;
		}
		case 'stepUp':
			return m.stepUp;
		case 'sessionRequired':
			return m.sessionRequired;
		case 'forbidden': {
			const c = error.details.code ?? '';
			if (c === 'read_only_book') return m.readOnlyBook;
			// reauth_required (a recent sign-in, not a step-up), folder_denied, peer_key_mismatch: named, never generic.
			if (c in m.codes) return m.codes[c as keyof typeof m.codes];
			return m.forbidden;
		}
		case 'orgRequired':
			return m.orgRequired;
		case 'unprocessable': {
			const c = error.details.code ?? '';
			if (c in m.codes) return m.codes[c as keyof typeof m.codes];
			return m.refused;
		}
		case 'conflict': {
			const c = error.details.code ?? '';
			if (c in m.codes) return m.codes[c as keyof typeof m.codes];
			const d = error.details.detail ?? '';
			for (const [re, key] of CONFLICTS) if (re.test(d)) return m.conflicts[key];
			return d ? fmt(m.conflictWith, { detail: d }) : m.conflict;
		}
		case 'soleAdminVaults':
			return m.soleAdminVaults;
		case 'tooLarge':
			return m.tooLarge;
		case 'rateLimited': {
			const s = error.details.retryAfter;
			return s ? fmt(m.rateLimitedIn, { s }) : m.rateLimited;
		}
		case 'accountLocked':
			return lockedMessage(error.details.retryAfter, t);
		case 'server':
			return m.server;
		case 'offline':
			return m.offline;
		case 'invalidResponse':
			return m.invalidResponse;
		default:
			return fmt(m.unexpectedStatus, { status: error.status ?? '?' });
	}
}

// ---- decoding -------------------------------------------------------------------

class Shape extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUUID(value: string): boolean {
	return UUID.test(value);
}

/** Session ids are the SHA-256 hex of the token (ADMIN.md, Formatos). */
export function isSessionId(value: string): boolean {
	return /^[0-9a-f]{64}$/.test(value);
}

/** Invite ids are the SHA-256 hex of the invite token, like sessions. */
export const isInviteId = isSessionId;

function object(v: unknown): Record<string, unknown> {
	if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Shape('object');
	return v as Record<string, unknown>;
}
function str(v: unknown): string {
	if (typeof v !== 'string') throw new Shape('string');
	return v;
}
function strOrNull(v: unknown): string | null {
	return v === null || v === undefined ? null : str(v);
}
function int(v: unknown): number {
	if (typeof v !== 'number' || !Number.isSafeInteger(v)) throw new Shape('int');
	return v;
}
function intOrNull(v: unknown): number | null {
	return v === null || v === undefined ? null : int(v);
}
function num(v: unknown): number {
	if (typeof v !== 'number' || !Number.isFinite(v)) throw new Shape('number');
	return v;
}
function bool(v: unknown): boolean {
	if (typeof v !== 'boolean') throw new Shape('bool');
	return v;
}
function uuid(v: unknown): string {
	const s = str(v);
	if (!isUUID(s)) throw new Shape('uuid');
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
function page<T>(raw: unknown, item: (raw: unknown) => T): Page<T> {
	const o = object(raw);
	return { items: list(o.items, item), more: bool(o.more), next: strOrNull(o.next) };
}

export function decodeUser(raw: unknown): AdminUser {
	const o = object(raw);
	return {
		id: uuid(o.id),
		username: str(o.username),
		displayName: str(o.display_name),
		state: oneOf(o.state, ['active', 'disabled', 'locked'] as const),
		disabledAt: strOrNull(o.disabled_at),
		failedLogins: int(o.failed_logins),
		lockedUntil: strOrNull(o.locked_until),
		sessions: int(o.sessions),
		ownedVaults: int(o.owned_vaults),
		vaults: int(o.vaults),
		createdAt: str(o.created_at),
		lastLoginAt: strOrNull(o.last_login_at),
		lastSeenAt: strOrNull(o.last_seen_at),
		// Absent on a server before migration 0009: nobody is a server admin there.
		serverAdmin: o.server_admin === undefined ? false : bool(o.server_admin),
		ownedVaultIds: o.owned_vault_ids === undefined ? null : list(o.owned_vault_ids, uuid)
	};
}

/** Only a label: a kind added by a newer server must not take the whole page down. */
function sessionClient(v: unknown): SessionClient {
	if (v === undefined) return 'cli';
	const s = str(v);
	return SESSION_CLIENTS.find((c) => c === s) ?? 'unknown';
}

function decodeSession(raw: unknown): AdminSession {
	const o = object(raw);
	const id = str(o.id);
	if (!isSessionId(id)) throw new Shape('session id');
	return {
		id,
		userId: uuid(o.user_id),
		username: str(o.username),
		createdAt: str(o.created_at),
		lastUsedAt: str(o.last_used_at),
		expiresAt: str(o.expires_at),
		client: sessionClient(o.client)
	};
}

export function decodeVault(raw: unknown): AdminVault {
	const o = object(raw);
	const owner = object(o.owner);
	const fed = o.federation === null || o.federation === undefined ? null : object(o.federation);
	return {
		id: uuid(o.id),
		slug: str(o.slug),
		name: str(o.name),
		owner: { id: uuid(owner.id), username: str(owner.username) },
		members: int(o.members),
		federatedMembers: int(o.federated_members),
		notes: int(o.notes),
		crdtBytes: int(o.crdt_bytes),
		federation: fed
			? {
					role: oneOf(fed.role, ['home', 'follower'] as const),
					activeLinks: int(fed.active_links),
					mode: fed.mode === undefined ? 'replica' : oneOf(fed.mode, ['replica', 'mirror'] as const),
					publish: fed.publish === true
				}
			: null,
		createdAt: str(o.created_at),
		headSeq: int(o.head_seq),
		lastChangeAt: strOrNull(o.last_change_at),
		invitesActive: int(o.invites_active),
		kind: o.kind === undefined || o.kind === null ? null : oneOf(o.kind, BOOK_KINDS),
		group:
			o.group === undefined || o.group === null
				? null
				: (() => {
						const g = object(o.group);
						return { id: uuid(g.id), slug: str(g.slug), name: str(g.name) };
					})(),
		readOnly: o.read_only === undefined || o.read_only === null ? null : bool(o.read_only)
	};
}

function ref(raw: unknown): Ref {
	const o = object(raw);
	return { id: uuid(o.id), username: str(o.username) };
}

function roleRef(raw: unknown): { id: string; name: string } {
	const o = object(raw);
	return { id: uuid(o.id), name: str(o.name) };
}

function decodeMember(raw: unknown): VaultMember {
	const x = object(raw);
	return {
		user: ref(x.user),
		displayName: str(x.display_name),
		role: roleRef(x.role),
		owner: bool(x.owner),
		joinedAt: str(x.joined_at)
	};
}

export function decodeUserBooks(raw: unknown): UserBooks {
	const o = object(raw);
	return {
		items: list(o.items, (b) => {
			const x = object(b);
			const v = object(x.vault);
			const managed = bool(x.managed);
			return {
				vault: { id: uuid(v.id), slug: str(v.slug), name: str(v.name), kind: oneOf(v.kind, BOOK_KINDS) },
				owner: bool(x.owner),
				level: oneOf(x.level, REACH_LEVELS),
				ceilings: list(x.ceilings ?? [], str),
				direct: x.direct === null || x.direct === undefined ? null : roleRef(x.direct),
				groups: list(x.groups, (g) => {
					const y = object(g);
					const gr = object(y.group);
					return {
						group: { id: uuid(gr.id), slug: str(gr.slug), name: str(gr.name) },
						role: roleRef(y.role),
						inherited: bool(y.inherited)
					};
				}),
				org: x.org === null || x.org === undefined ? null : roleRef(object(x.org).role),
				unmanaged: managed ? null : oneOf(x.managed_reason, ['personal', 'mirror', 'federated'] as const)
			};
		}),
		next: strOrNull(o.next_cursor)
	};
}

export function decodeMembers(raw: unknown): VaultMembers {
	const o = object(raw);
	return {
		members: list(o.members, decodeMember),
		roles: list(o.roles, (r) => {
			const x = object(r);
			return {
				id: uuid(x.id),
				name: str(x.name),
				seed: bool(x.seed),
				members: int(x.members),
				level: x.level === undefined ? null : oneOf(x.level, REACH_LEVELS),
				sensitive: x.sensitive === undefined ? null : bool(x.sensitive)
			};
		})
	};
}

export function decodeInvite(raw: unknown): AdminInvite {
	const o = object(raw);
	const id = str(o.id);
	if (!isInviteId(id)) throw new Shape('invite id');
	const v = object(o.vault);
	const inviter = object(o.inviter);
	return {
		id,
		vault: { id: uuid(v.id), slug: str(v.slug), name: str(v.name) },
		inviter: { id: uuid(inviter.id), username: str(inviter.username) },
		role: roleRef(o.role),
		emailHint: strOrNull(o.email_hint),
		maxUses: int(o.max_uses),
		useCount: int(o.use_count),
		state: oneOf(o.state, ['active', 'expired', 'revoked', 'exhausted'] as const),
		expiresAt: str(o.expires_at),
		createdAt: str(o.created_at),
		revokedAt: strOrNull(o.revoked_at)
	};
}

function decodeFederation(raw: unknown): AdminFederation {
	const o = object(raw);
	const v = object(o.vault);
	return {
		id: uuid(o.id),
		vault: { id: uuid(v.id), slug: str(v.slug), name: str(v.name) },
		role: oneOf(o.role, ['home', 'follower'] as const),
		peerUrl: str(o.peer_url),
		jurisdiction: strOrNull(o.jurisdiction),
		status: oneOf(o.status, ['active', 'revoked', 'severed'] as const),
		lastAckedSeq: int(o.last_acked_seq),
		controlSeq: intOrNull(o.control_seq),
		createdAt: str(o.created_at),
		revokedAt: strOrNull(o.revoked_at),
		mode: o.mode === undefined ? 'replica' : oneOf(o.mode, ['replica', 'mirror'] as const),
		lagSeq: o.lag_seq === undefined ? 0 : int(o.lag_seq),
		pendingDeletes: o.pending_deletes === undefined ? 0 : int(o.pending_deletes),
		oldestPendingDeleteAt: strOrNull(o.oldest_pending_delete_at),
		lastContactAt: strOrNull(o.last_contact_at),
		pausedAt: strOrNull(o.paused_at),
		promotedAt: strOrNull(o.promoted_at),
		homeSeq: o.home_seq === undefined ? 0 : int(o.home_seq),
		violations24h: o.violations_24h === undefined ? 0 : int(o.violations_24h),
		divergent24h: o.divergent_24h === undefined ? 0 : int(o.divergent_24h),
		backfill: backfill(o.backfill),
		lastIntegrityAt: strOrNull(o.last_integrity_at)
	};
}

function backfill(raw: unknown): AdminFederation['backfill'] {
	if (raw === undefined || raw === null) return null;
	const b = object(raw);
	return { active: bool(b.active), synced: int(b.synced), total: int(b.total) };
}

function decodeToken(raw: unknown): AdminToken {
	const o = object(raw);
	return {
		id: uuid(o.id),
		name: str(o.name),
		state: oneOf(o.state, ['active', 'expired', 'revoked'] as const),
		createdAt: str(o.created_at),
		lastUsedAt: strOrNull(o.last_used_at),
		expiresAt: str(o.expires_at),
		revokedAt: strOrNull(o.revoked_at),
		current: bool(o.current),
		...credential(o)
	};
}

/** kind + user of a token or session; a server before migration 0009 sends neither (always a token). */
function credential(o: Record<string, unknown>): { kind: CredentialKind; user: Ref | null } {
	const kind = o.kind === undefined ? 'token' : oneOf(o.kind, ['token', 'session'] as const);
	const user = o.user === undefined || o.user === null ? null : ref(o.user);
	if (kind === 'session' && user === null) throw new Shape('session without user');
	return { kind, user: kind === 'session' ? user : null };
}

export function decodeTokenRef(raw: unknown): TokenRef {
	const t = object(raw);
	return { id: uuid(t.id), name: str(t.name), expiresAt: str(t.expires_at), ...credential(t) };
}

/** The lps_ format of lumi-server (internal/admin/token.go): lps_ + base64url of 32 bytes. */
const SESSION_TOKEN = /^lps_[A-Za-z0-9_-]{43}$/;

export function decodeLogin(raw: unknown): AdminLogin {
	const o = object(raw);
	const token = str(o.token);
	const ref = decodeTokenRef(o);
	if (!SESSION_TOKEN.test(token) || ref.kind !== 'session') throw new Shape('admin session');
	return { token, ref };
}

function decodeAudit(raw: unknown): AuditEntry {
	const o = object(raw);
	return {
		id: int(o.id),
		createdAt: str(o.created_at),
		action: str(o.action),
		userId: uuidOrNull(o.user_id),
		vaultId: uuidOrNull(o.vault_id),
		ip: strOrNull(o.ip),
		userAgent: strOrNull(o.user_agent),
		payload: o.payload ?? null
	};
}

export function decodeStatus(raw: unknown): AdminStatus {
	const o = object(raw);
	return {
		version: str(o.version),
		schemaVersion: int(o.schema_version),
		schemaDirty: bool(o.schema_dirty),
		pendingMigrations: int(o.pending_migrations),
		users: int(o.users),
		sessions: int(o.sessions),
		vaults: int(o.vaults),
		notes: int(o.notes),
		federations: int(o.federations),
		feedConnections: int(o.feed_connections),
		wsConnections: int(o.ws_connections),
		startedAt: str(o.started_at),
		token: decodeTokenRef(o.token),
		dbLatencyMs: num(o.db_latency_ms),
		usersDisabled: int(o.users_disabled),
		usersLocked: int(o.users_locked),
		crdtBytes: int(o.crdt_bytes),
		logins24h: int(o.logins_24h),
		loginFailures24h: int(o.login_failures_24h),
		invitesActive: int(o.invites_active),
		goVersion: str(o.go_version)
	};
}

// ---- client ---------------------------------------------------------------------

export type AdminFetch = (input: string, init: RequestInit) => Promise<Response>;

export interface AdminClientOptions {
	readonly fetch?: AdminFetch;
	readonly timeoutMs?: number;
	/** The panel user's address, sent as X-Forwarded-For for the audit and the failure budget. */
	readonly forwardedFor?: string;
	/** Ends every call of this client, on top of the timeout of each. */
	readonly signal?: AbortSignal;
}

/** Only an address: anything else would let a header value reach the request unchecked. */
export function safeAddress(ip: string | undefined): string | undefined {
	const v = ip?.trim();
	return v && /^[0-9A-Fa-f:.]{2,45}$/.test(v) ? v : undefined;
}

function pathId(value: string): string {
	if (!isUUID(value)) throw new AdminError('notFound', 404);
	return value.toLowerCase();
}

function query(params: Record<string, string | number | boolean | undefined>): string {
	const q = new URLSearchParams();
	for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') q.set(k, String(v));
	const s = q.toString();
	return s ? `?${s}` : '';
}

export class AdminClient {
	readonly baseURL: string;
	readonly #token: string;
	readonly #fetch: AdminFetch;
	readonly #timeoutMs: number;
	readonly #forwardedFor: string | undefined;
	readonly #stop: AbortSignal | undefined;

	/** token '' makes a client without credentials: only login() works with it. */
	constructor(baseURL: string, token: string, options: AdminClientOptions = {}) {
		const url = new URL(baseURL);
		if (url.protocol !== 'http:' && url.protocol !== 'https:') {
			throw new TypeError('the admin API URL must be http or https');
		}
		this.baseURL = url.href.replace(/\/+$/, '');
		this.#token = token;
		this.#fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
		this.#timeoutMs = options.timeoutMs ?? 15_000;
		this.#forwardedFor = safeAddress(options.forwardedFor);
		this.#stop = options.signal;
	}

	async status(): Promise<AdminStatus> {
		return this.#json('GET', '/status', undefined, decodeStatus);
	}

	/**
	 * POST /session (no token): a server admin's username + password become an lps_ session. Every refusal is the
	 * same 401 (kind "unauthorized"); throttling is 429.
	 */
	async login(username: string, password: string): Promise<AdminLogin> {
		return this.#json('POST', '/session', { username, password }, decodeLogin);
	}

	/**
	 * POST /session/mfa {mfa_token, method, code} (no token): the second step of a login that answered mfa_required
	 * (SPEC-ENTERPRISE §13.3). 401 invalid_code spends an attempt; 401 invalid_mfa_token means start again.
	 */
	async loginMFA(mfaToken: string, method: 'totp' | 'recovery', code: string): Promise<AdminLogin> {
		return this.#json('POST', '/session/mfa', { mfa_token: mfaToken, method, code }, decodeLogin);
	}

	/** DELETE /session: revokes this client's own lps_ session ("Sair"). */
	async logout(): Promise<void> {
		return this.#empty('DELETE', '/session');
	}

	async setServerAdmin(id: string, enabled: boolean): Promise<void> {
		return this.#empty('POST', `/users/${pathId(id)}/server-admin`, { enabled });
	}

	async users(
		o: PageOptions & { q?: string; state?: UserStateFilter; serverAdmin?: boolean } = {}
	): Promise<Page<AdminUser>> {
		const qs = query({
			q: o.q,
			state: o.state,
			server_admin: o.serverAdmin ? true : undefined,
			after: o.after,
			limit: o.limit
		});
		return this.#json('GET', `/users${qs}`, undefined, (r) => page(r, decodeUser));
	}

	async user(id: string): Promise<AdminUser> {
		return this.#json('GET', `/users/${pathId(id)}`, undefined, decodeUser);
	}

	/** GET /sso/requests: who signed in with a provider and got no account. 404 on a server without them. */
	async accessRequests(o: { state?: RequestState; provider?: string; q?: string; cursor?: string; limit?: number } = {}): Promise<RequestPage> {
		return this.#json('GET', `/sso/requests${query({ state: o.state, provider_id: o.provider, q: o.q, cursor: o.cursor, limit: o.limit })}`, undefined, decodeRequests);
	}

	async createUser(username: string, password: string, displayName = ''): Promise<AdminUser> {
		const body: Record<string, string> = { username, password };
		if (displayName) body.display_name = displayName;
		return this.#json('POST', '/users', body, decodeUser);
	}

	async setPassword(id: string, password: string): Promise<void> {
		return this.#empty('POST', `/users/${pathId(id)}/password`, { password });
	}

	async disableUser(id: string): Promise<void> {
		return this.#empty('POST', `/users/${pathId(id)}/disable`);
	}

	async enableUser(id: string): Promise<void> {
		return this.#empty('POST', `/users/${pathId(id)}/enable`);
	}

	async unlockUser(id: string): Promise<void> {
		return this.#empty('POST', `/users/${pathId(id)}/unlock`);
	}

	/** Ends every session of the user; resolves to how many there were. */
	async revokeUserSessions(id: string): Promise<number> {
		return this.#json('DELETE', `/users/${pathId(id)}/sessions`, undefined, (r) => int(object(r).revoked));
	}

	async deleteUser(id: string, deleteOwnedVaults = false): Promise<void> {
		const q = deleteOwnedVaults ? '?delete_owned_vaults=true' : '';
		return this.#empty('DELETE', `/users/${pathId(id)}${q}`);
	}

	async sessions(o: PageOptions & { user?: string } = {}): Promise<Page<AdminSession>> {
		const user = o.user === undefined ? undefined : pathId(o.user);
		return this.#json(
			'GET',
			`/sessions${query({ user, after: o.after, limit: o.limit })}`,
			undefined,
			(r) => page(r, decodeSession)
		);
	}

	async revokeSession(id: string): Promise<void> {
		if (!isSessionId(id)) return Promise.reject(new AdminError('notFound', 404));
		return this.#empty('DELETE', `/sessions/${id}`);
	}

	async vaults(o: PageOptions & { user?: string; q?: string } = {}): Promise<Page<AdminVault>> {
		const user = o.user === undefined ? undefined : pathId(o.user);
		return this.#json(
			'GET',
			`/vaults${query({ user, q: o.q, after: o.after, limit: o.limit })}`,
			undefined,
			(r) => page(r, decodeVault)
		);
	}

	async vault(id: string): Promise<AdminVault> {
		return this.#json('GET', `/vaults/${pathId(id)}`, undefined, decodeVault);
	}

	async deleteVault(id: string): Promise<void> {
		return this.#empty('DELETE', `/vaults/${pathId(id)}`);
	}

	async vaultMembers(id: string): Promise<VaultMembers> {
		return this.#json('GET', `/vaults/${pathId(id)}/members`, undefined, decodeMembers);
	}

	/** Adds a person to a book or changes their direct role (SPEC-ADMIN §2.11). lps_ only; step-up when it widens. */
	async putVaultMember(vault: string, user: string, roleId: string): Promise<VaultMember> {
		return this.#json('PUT', `/vaults/${pathId(vault)}/members/${pathId(user)}`, { role_id: pathId(roleId) }, decodeMember);
	}

	/** Removes the direct role; access through a group or the organization stays (SPEC-ADMIN §2.11, rule 12). */
	async deleteVaultMember(vault: string, user: string): Promise<void> {
		return this.#empty('DELETE', `/vaults/${pathId(vault)}/members/${pathId(user)}`);
	}

	/** Every book a person reaches and why; null on a server without the route (404 or 405). */
	async userBooks(user: string, o: { q?: string; limit?: number; cursor?: string } = {}): Promise<UserBooks | null> {
		const qs = query({ q: o.q, limit: o.limit, cursor: o.cursor });
		try {
			return await this.#json('GET', `/users/${pathId(user)}/books${qs}`, undefined, decodeUserBooks);
		} catch (e) {
			if (e instanceof AdminError && (e.kind === 'notFound' || e.status === 405)) return null;
			throw e;
		}
	}

	async invites(o: PageOptions & { vault?: string; state?: 'active' | 'all' } = {}): Promise<Page<AdminInvite>> {
		const vault = o.vault === undefined ? undefined : pathId(o.vault);
		const qs = query({ vault, state: o.state, after: o.after, limit: o.limit });
		return this.#json('GET', `/invites${qs}`, undefined, (r) => page(r, decodeInvite));
	}

	async revokeInvite(id: string): Promise<void> {
		if (!isInviteId(id)) return Promise.reject(new AdminError('notFound', 404));
		return this.#empty('DELETE', `/invites/${id}`);
	}

	async federations(o: PageOptions & { vault?: string; mode?: FederationMode } = {}): Promise<Page<AdminFederation>> {
		const vault = o.vault === undefined ? undefined : pathId(o.vault);
		return this.#json(
			'GET',
			`/federations${query({ vault, mode: o.mode, after: o.after, limit: o.limit })}`,
			undefined,
			(r) => page(r, decodeFederation)
		);
	}

	async federation(id: string): Promise<AdminFederation> {
		return this.#json('GET', `/federations/${pathId(id)}`, undefined, decodeFederation);
	}

	/** Stops the link without revoking it (reversible). 409 when it is not active. */
	async pauseFederation(id: string): Promise<AdminFederation> {
		return this.#json('POST', `/federations/${pathId(id)}/pause`, undefined, decodeFederation);
	}

	async resumeFederation(id: string): Promise<AdminFederation> {
		return this.#json('POST', `/federations/${pathId(id)}/resume`, undefined, decodeFederation);
	}

	/** Mirror side only: forgets home_seq and runs a full pass again. 409 unless connected. */
	async resyncFederation(id: string): Promise<AdminFederation> {
		return this.#json('POST', `/federations/${pathId(id)}/resync`, {}, decodeFederation);
	}

	async revokeFederation(id: string): Promise<void> {
		return this.#empty('DELETE', `/federations/${pathId(id)}`);
	}

	async tokens(o: PageOptions = {}): Promise<Page<AdminToken>> {
		return this.#json('GET', `/tokens${query({ after: o.after, limit: o.limit })}`, undefined, (r) =>
			page(r, decodeToken)
		);
	}

	async revokeToken(id: string): Promise<void> {
		return this.#empty('DELETE', `/tokens/${pathId(id)}`);
	}

	async audit(q: AuditQuery = {}): Promise<AuditPage> {
		const user = q.user === undefined ? undefined : pathId(q.user);
		const vault = q.vault === undefined ? undefined : pathId(q.vault);
		if (q.action !== undefined && !isAuditAction(q.action)) throw new AdminError('invalid', 400, { field: 'action' });
		const qs = query({
			before: q.before,
			limit: q.limit,
			scope: q.scope,
			user,
			vault,
			action: q.action,
			since: q.since,
			until: q.until
		});
		return this.#json('GET', `/audit${qs}`, undefined, (raw) => {
			const o = object(raw);
			return { entries: list(o.entries, decodeAudit), more: bool(o.more), next: strOrNull(o.next) };
		});
	}

	// ---- step-up (SPEC-ADMIN §7.3, SPEC-ENTERPRISE §13.4) -----------------------------------

	/**
	 * POST /step-up {password, method?, code?} (lps_ sessions only): proves the person is still at the keyboard and
	 * leaves a 5-minute mark on the session, so the refused call can be sent again (SPEC-ENTERPRISE §13.4). With a
	 * second factor enrolled the API answers 401 mfa_required until a code comes too. The password goes to the API
	 * once and is never stored or logged by the panel.
	 */
	async stepUp(password: string, factor?: { method: 'totp' | 'recovery'; code: string }): Promise<string | null> {
		const body: Record<string, string> = { password };
		if (factor) {
			body.method = factor.method;
			body.code = factor.code;
		}
		return this.#json('POST', '/step-up', body, (raw) => {
			const o = object(raw);
			return typeof o.expires_at === 'string' ? o.expires_at : null;
		});
	}

	/** POST /users/{id}/mfa/reset {username} (re-typed; SPEC-ENTERPRISE §7.4, §13.5): how many factors went. */
	async resetMFA(id: string, username: string): Promise<number> {
		return this.#json('POST', `/users/${pathId(id)}/mfa/reset`, { username }, (r) => int(object(r).factors));
	}

	// ---- organization (SPEC-ENTERPRISE §15.1) ------------------------------------------

	/** GET /org: null when the server has no organization (404). */
	async org(): Promise<Org | null> {
		try {
			return await this.#json('GET', '/org', undefined, decodeOrg);
		} catch (e) {
			if (e instanceof AdminError && (e.kind === 'notFound' || e.kind === 'orgRequired')) return null;
			throw e;
		}
	}

	async createOrg(input: {
		name: string;
		slug: string;
		defaultRole: 'member' | 'guest';
		auditRetentionDays: number;
		owners: readonly string[];
	}): Promise<Org> {
		return this.#json(
			'POST',
			'/org',
			{
				name: input.name,
				slug: input.slug,
				default_role: input.defaultRole,
				audit_retention_days: input.auditRetentionDays,
				owners: input.owners
			},
			decodeOrg
		);
	}

	async updateOrg(patch: { name?: string; defaultRole?: 'member' | 'guest' }): Promise<Org> {
		const body: Record<string, string> = {};
		if (patch.name !== undefined) body.name = patch.name;
		if (patch.defaultRole !== undefined) body.default_role = patch.defaultRole;
		return this.#json('PATCH', '/org', body, decodeOrg);
	}

	async deleteOrg(): Promise<void> {
		return this.#empty('DELETE', '/org');
	}

	async orgMembers(o: PageOptions & { q?: string } = {}): Promise<Page<OrgMember>> {
		return this.#json('GET', `/org/members${query({ q: o.q, after: o.after, limit: o.limit })}`, undefined, (r) =>
			page(r, decodeOrgMember)
		);
	}

	async setOrgRole(user: string, role: OrgRole): Promise<void> {
		return this.#empty('PATCH', `/org/members/${pathId(user)}`, { role });
	}

	// ---- groups --------------------------------------------------------------------------

	async groups(): Promise<Group[]> {
		return this.#json('GET', '/groups', undefined, (r) => items(r, decodeGroup));
	}

	async groupTree(): Promise<GroupNode[]> {
		return this.#json('GET', '/groups/tree', undefined, decodeTree);
	}

	async group(id: string): Promise<Group> {
		return this.#json('GET', `/groups/${pathId(id)}`, undefined, decodeGroup);
	}

	async createGroup(input: { slug: string; name: string; parentId?: string | null; description?: string }): Promise<Group> {
		const body: Record<string, unknown> = { slug: input.slug, name: input.name };
		if (input.parentId) body.parent_id = pathId(input.parentId);
		if (input.description) body.description = input.description;
		return this.#json('POST', '/groups', body, decodeGroup);
	}

	async updateGroup(id: string, patch: { name?: string; description?: string }): Promise<Group> {
		return this.#json('PATCH', `/groups/${pathId(id)}`, patch, decodeGroup);
	}

	async deleteGroup(id: string): Promise<void> {
		return this.#empty('DELETE', `/groups/${pathId(id)}`);
	}

	async reparentGroup(id: string, parentId: string | null): Promise<void> {
		return this.#empty('POST', `/groups/${pathId(id)}/parent`, { parent_id: parentId === null ? null : pathId(parentId) });
	}

	async groupMembers(id: string): Promise<GroupMember[]> {
		return this.#json('GET', `/groups/${pathId(id)}/members`, undefined, (r) => items(r, decodeGroupMember));
	}

	async setGroupMember(id: string, user: string, role: GroupRole): Promise<void> {
		return this.#empty('PUT', `/groups/${pathId(id)}/members/${pathId(user)}`, { role });
	}

	async removeGroupMember(id: string, user: string): Promise<void> {
		return this.#empty('DELETE', `/groups/${pathId(id)}/members/${pathId(user)}`);
	}

	async userGroups(user: string): Promise<UserGroup[]> {
		return this.#json('GET', `/users/${pathId(user)}/groups`, undefined, (r) => items(r, decodeUserGroup));
	}

	// ---- books -----------------------------------------------------------------------------

	async grants(vault: string): Promise<Grant[]> {
		return this.#json('GET', `/vaults/${pathId(vault)}/grants`, undefined, (r) => items(r, decodeGrant));
	}

	/**
	 * A book's restricted folders (SPEC-ENTERPRISE §8.9): prefixes, subjects and counts, read-only. Null when the
	 * server predates the route or the book is personal (both answer 404): the page shows a note, not an error.
	 */
	async folderRules(vault: string): Promise<FolderRule[] | null> {
		return this.optional(`/vaults/${pathId(vault)}/folders`, decodeFolderRules);
	}

	/**
	 * Creates a rule (SPEC-ENTERPRISE §8.9, §15.1 `PUT /vaults/{id}/folders`; the body of the public
	 * `PUT /api/vaults/{vault}/folders` without an id). The admin route only creates: a body with an `id` answers
	 * `409 rule_update_refused`, since a rule's allow-list belongs to the book's own managers. Step-up (§15.2).
	 */
	async putFolderRule(vault: string, input: { prefix: string; acl: readonly FolderACLInput[] }): Promise<FolderRuleSaved> {
		const body: Record<string, unknown> = { prefix: input.prefix, acl: input.acl.map(folderACLBody) };
		return this.#json('PUT', `/vaults/${pathId(vault)}/folders`, body, decodeFolderRuleSaved);
	}

	/** `DELETE /vaults/{id}/folders/{rule}` (§15.1): the notes stay where they are and follow the book access again. */
	async deleteFolderRule(vault: string, rule: string): Promise<void> {
		return this.change('DELETE', `/vaults/${pathId(vault)}/folders/${pathId(rule)}`);
	}

	/**
	 * `POST /vaults/{id}/folders/{rule}/managers` (§8.2): an org admin adds a write-level manager to a rule of a group or
	 * org book whose managers all left. Step-up, audited; the server notifies the allow-list and the book Admins.
	 */
	async addFolderManager(vault: string, rule: string, subject: { kind: 'user' | 'group'; id: string }): Promise<void> {
		return this.change('POST', `/vaults/${pathId(vault)}/folders/${pathId(rule)}/managers`, {
			subject_kind: subject.kind,
			subject_id: pathId(subject.id)
		});
	}

	async putGrant(
		vault: string,
		input: { subjectKind: 'group' | 'org'; subjectId?: string | null; roleId: string; noInherit: boolean }
	): Promise<Grant> {
		const body: Record<string, unknown> = {
			subject_kind: input.subjectKind,
			role_id: pathId(input.roleId),
			no_inherit: input.noInherit
		};
		if (input.subjectKind === 'group' && input.subjectId) body.subject_id = pathId(input.subjectId);
		return this.#json('PUT', `/vaults/${pathId(vault)}/grants`, body, decodeGrant);
	}

	async deleteGrant(vault: string, grant: string): Promise<void> {
		return this.#empty('DELETE', `/vaults/${pathId(vault)}/grants/${pathId(grant)}`);
	}

	async selfAdd(vault: string, roleId: string): Promise<void> {
		return this.#empty('POST', `/vaults/${pathId(vault)}/self-add`, { role_id: pathId(roleId) });
	}

	async patchVault(
		vault: string,
		patch: { kind?: BookKind; groupId?: string; readOnly?: boolean }
	): Promise<AdminVault> {
		const body: Record<string, unknown> = {};
		if (patch.kind !== undefined) body.kind = patch.kind;
		if (patch.groupId !== undefined) body.group_id = pathId(patch.groupId);
		if (patch.readOnly !== undefined) body.read_only = patch.readOnly;
		return this.#json('PATCH', `/vaults/${pathId(vault)}`, body, decodeVault);
	}

	// ---- federation v2 trust (SPEC-ENTERPRISE §14, E6) ---------------------------------------

	/** Trusted servers and this server's own fingerprint; null when the server predates E6 (404). */
	async trustedServers(): Promise<TrustList | null> {
		return this.optional('/trusted-servers', decodeTrustList);
	}

	/** Per-link counters (frames, last frame, denials by cause); null without E6. */
	async federationHealth(): Promise<LinkHealth[] | null> {
		return this.optional('/federation/health', decodeHealth);
	}

	/**
	 * Approves a peer once (§14.2). `fingerprint` is what the operator typed after comparing it out of band; the server
	 * checks it against the key (given, or fetched from the peer) and answers `409 fingerprint_mismatch` otherwise.
	 */
	async approveTrust(input: {
		url: string;
		fingerprint: string;
		publicKey?: string;
		orgName?: string;
		level: TrustLevel;
		ceiling: string[] | null;
		allowedSubjects: string[] | null;
		expiresAt: string | null;
	}): Promise<Trust> {
		const body: Record<string, unknown> = { url: input.url, fingerprint: input.fingerprint, trust_level: input.level };
		if (input.publicKey) body.public_key = input.publicKey;
		if (input.orgName) body.org_name = input.orgName;
		if (input.ceiling !== null) body.ceiling = input.ceiling;
		if (input.allowedSubjects !== null) body.allowed_subjects = input.allowedSubjects;
		if (input.expiresAt !== null) body.expires_at = input.expiresAt;
		return this.#json('POST', '/trusted-servers', body, decodeTrust);
	}

	/** Level, ceiling, subjects, name or expiry; `patch` holds only what changed (`trustPatch`). */
	async updateTrust(id: string, patch: Record<string, unknown>): Promise<Trust> {
		return this.#json('PATCH', `/trusted-servers/${pathId(id)}`, patch, decodeTrust);
	}

	/** Revokes the trust: every link with the peer is severed and its sessions close within 5 s (§14.4). */
	async revokeTrust(id: string): Promise<void> {
		return this.change('DELETE', `/trusted-servers/${pathId(id)}`);
	}

	/** Pins a new key the operator typed and compared out of band; never a pending key by default (§14.4). */
	async repinTrust(id: string, input: { publicKey: string; fingerprint: string }): Promise<Trust> {
		return this.#json('POST', `/trusted-servers/${pathId(id)}/repin`, { public_key: input.publicKey, fingerprint: input.fingerprint }, decodeTrust);
	}

	// ---- webhooks (SPEC-EVENTS §11) ----------------------------------------------------------

	/** Every subscription (host and masked path, never a URL or secret); null when the server has no webhook layer. */
	async webhooks(filter: { vault?: string; status?: WebhookStatus } = {}): Promise<AdminWebhook[] | null> {
		const vault = filter.vault === undefined ? undefined : pathId(filter.vault);
		try {
			return await this.#json('GET', `/webhooks${query({ vault, status: filter.status })}`, undefined, decodeWebhookList);
		} catch (e) {
			if (e instanceof AdminError && (e.kind === 'notFound' || e.status === 405)) return null;
			throw e;
		}
	}

	/** Counts per state and the oldest pending age; null without the webhook layer. */
	async webhookStats(): Promise<WebhookStats | null> {
		return this.optional('/webhooks/stats', decodeWebhookStats);
	}

	/** Pause, resume (re-verifies a disabled one) or disable (reason `admin`). Step-up; audited `webhook.admin.*`. */
	async webhookAction(id: string, action: WebhookAction): Promise<void> {
		return this.change('POST', `/webhooks/${pathId(id)}/${action}`);
	}

	/** Deletes a subscription with its secrets and deliveries. Step-up; audited `webhook.admin.delete`. */
	async deleteWebhook(id: string): Promise<void> {
		return this.change('DELETE', `/webhooks/${pathId(id)}`);
	}

	// ---- access ----------------------------------------------------------------------------

	async accessMatrix(filter: { user: string } | { group: string } | { vault: string }): Promise<MatrixRow[]> {
		const [k, v] = Object.entries(filter)[0] as [string, string];
		return this.#json('GET', `/access/matrix?${k}=${pathId(v)}`, undefined, (r) => items(r, decodeMatrixRow));
	}

	/**
	 * A read of a route that a newer server wave adds (providers E2, policies E4): null when this server does not
	 * have it yet (404 or 405), so the page can hide the section instead of failing.
	 */
	async optional<T>(path: string, decode: (raw: unknown) => T): Promise<T | null> {
		if (!/^\/[a-z0-9/_-]{1,64}$/.test(path)) throw new AdminError('notFound', 404);
		try {
			return await this.#json('GET', path, undefined, decode);
		} catch (e) {
			if (e instanceof AdminError && (e.kind === 'notFound' || e.status === 405)) return null;
			throw e;
		}
	}

	/** A JSON change on a route of a newer wave; the caller has checked the route exists. */
	async change(method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<void> {
		if (!/^\/[a-z0-9/_-]{1,128}$/.test(path)) throw new AdminError('notFound', 404);
		const res = await this.#send(method, path, body);
		await res.body?.cancel();
	}

	/** A change whose answer matters (the id of what was created, a test's result). */
	async send<T>(method: 'POST' | 'PATCH' | 'PUT', path: string, body: unknown, decode: (raw: unknown) => T): Promise<T> {
		if (!/^\/[a-z0-9/_-]{1,128}$/.test(path)) throw new AdminError('notFound', 404);
		return this.#json(method, path, body, decode);
	}

	/** GET that only cares whether the path exists: resolves on 2xx, throws the API's error otherwise. */
	async probe(path: string): Promise<void> {
		if (!/^\/[a-z0-9/_-]{1,128}$/.test(path)) throw new AdminError('notFound', 404);
		const res = await this.#send('GET', path, undefined);
		await res.body?.cancel();
	}

	async #json<T>(method: string, path: string, body: unknown, decode: (raw: unknown) => T): Promise<T> {
		const res = await this.#send(method, path, body);
		let raw: unknown;
		try {
			raw = await res.json();
		} catch (cause) {
			throw new AdminError('invalidResponse', res.status, {}, { cause });
		}
		try {
			return decode(raw);
		} catch (cause) {
			throw new AdminError('invalidResponse', res.status, {}, { cause });
		}
	}

	async #empty(method: string, path: string, body?: unknown): Promise<void> {
		const res = await this.#send(method, path, body);
		if (res.status !== 204) {
			await res.body?.cancel();
			throw new AdminError('unexpectedStatus', res.status);
		}
	}

	async #send(method: string, path: string, body: unknown): Promise<Response> {
		const headers: Record<string, string> = { Accept: 'application/json' };
		if (this.#token) headers.Authorization = `Bearer ${this.#token}`;
		if (this.#forwardedFor) headers['X-Forwarded-For'] = this.#forwardedFor;
		if (body !== undefined) headers['Content-Type'] = 'application/json';
		let res: Response;
		try {
			res = await this.#fetch(`${this.baseURL}/admin/v1${path}`, {
				method,
				headers,
				body: body === undefined ? undefined : JSON.stringify(body),
				redirect: 'error',
				signal: this.#stop ? AbortSignal.any([this.#stop, AbortSignal.timeout(this.#timeoutMs)]) : AbortSignal.timeout(this.#timeoutMs)
			});
		} catch (cause) {
			throw new AdminError('offline', undefined, {}, { cause });
		}
		if (res.ok) return res;
		let parsed: Record<string, unknown> | null = null;
		try {
			const raw: unknown = await res.json();
			parsed = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
		} catch {
			parsed = null;
		}
		throw adminErrorFor(res.status, parsed, res.headers.get('Retry-After'));
	}
}

/** One allow-list row as the rule form sends it (§8.2): org has no subject id. */
export interface FolderACLInput {
	readonly subjectKind: LocalFolderSubject;
	readonly subjectId: string | null;
	readonly level: FolderLevel;
}

function folderACLBody(a: FolderACLInput): Record<string, unknown> {
	const row: Record<string, unknown> = { subject_kind: a.subjectKind, level: a.level };
	if (a.subjectKind !== 'org' && a.subjectId) row.subject_id = pathId(a.subjectId);
	return row;
}
