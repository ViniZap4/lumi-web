import { type AuditEntry, isAuditAction, isUUID } from './admin.ts';
import { shortId } from './format.ts';
import { fmt } from './i18n/format.ts';
import { type Bundle, pt } from './i18n/index.ts';

/** The label of an action in the active language; actions without one show raw (they are identifiers, never translated). */
export function actionLabel(action: string, t: Bundle = pt): string {
	const labels: Record<string, string> = t.auditLabels.actions;
	return labels[action] ?? action;
}

export type ActionTone = 'admin' | 'alert' | 'auth' | 'neutral';

export function actionTone(action: string): ActionTone {
	if (action === 'auth.login_failed') return 'alert';
	if (action.startsWith('admin.')) return 'admin';
	if (action.startsWith('auth.')) return 'auth';
	if (action.endsWith('.delete') || action.endsWith('.revoke')) return 'alert';
	return 'neutral';
}

const ACCESS = /^(member|grant|role|group|org|idp|policy|folder\.rule|invite)\.|^federation\.trust\.|^auth\.mfa\.reset$|^admin\.(user\.(create|disable|enable|delete|server_admin|password|identity_prelink)|token\.|vault\.delete|invite\.revoke)|^vault\.(transfer|owner_auto_transfer|kind_change|read_only|federate)$/;

/** The rows that change who gets in or what they may do, for the overview; sign-ins and note work stay in the audit log. */
export function accessChanges(entries: readonly AuditEntry[]): AuditEntry[] {
	return entries.filter((e) => ACCESS.test(e.action));
}

/** The action filter of the audit page: groups (prefix.*) and the exact actions an operator looks for most. */
export function actionFilters(t: Bundle = pt): readonly { value: string; label: string }[] {
	const l = t.auditLabels.filters;
	return [
		{ value: '', label: l.all },
		{ value: 'admin.*', label: l.admin },
		{ value: 'auth.login_failed', label: l.loginFailed },
		{ value: 'auth.login', label: l.login },
		{ value: 'auth.*', label: l.auth },
		{ value: 'user.*', label: l.user },
		{ value: 'consent.*', label: l.consent },
		{ value: 'vault.*', label: l.vault },
		{ value: 'member.*', label: l.member },
		{ value: 'role.*', label: l.role },
		{ value: 'invite.*', label: l.invite },
		{ value: 'note.*', label: l.note },
		{ value: 'federation.*', label: l.federation }
	];
}

function payloadOf(e: Pick<AuditEntry, 'payload'>): Record<string, unknown> {
	return typeof e.payload === 'object' && e.payload !== null && !Array.isArray(e.payload)
		? (e.payload as Record<string, unknown>)
		: {};
}

export interface Parties {
	/** The person it happened to. */
	readonly subject: string | null;
	/** The person who did it, when that is someone else. */
	readonly actor: string | null;
	/** The panel session or token that did it, when the row names no person. */
	readonly token: string | null;
}

/** Rows whose `user_id` is the person it happened to: about oneself, or written by the admin API about an account. */
const ABOUT = /^(auth|user|consent|admin)\.|^(invite\.accept|group\.idp_sync)$/;
const BY_ADMIN = /^admin\.|^auth\.mfa\.reset$/;

/**
 * Who a row is about and who did it. The server uses `user_id` both ways: an `admin.*` row keeps the affected account
 * there and the panel session in `token_id`; most other rows keep the person who acted, and the affected one is in the
 * payload. `payload.actor` does not tell them apart: member and group changes made in the panel carry "admin" too.
 * `member.add` goes both ways: joining with an invite keeps the new member there, adding someone keeps who added them (a
 * member of another server is only a `member_key`, see `targetOf`).
 */
export function partiesOf(e: Pick<AuditEntry, 'action' | 'userId' | 'payload'>): Parties {
	const p = payloadOf(e);
	const id = (k: string) => (typeof p[k] === 'string' && isUUID(p[k]) ? (p[k] as string).toLowerCase() : null);
	const named = id('member_user_id') ?? id('user_id') ?? id('user') ?? id('owner_new');
	const about = ABOUT.test(e.action) || (e.action === 'member.add' && p.via === 'invite');
	const subject = named ?? (about ? e.userId : null);
	// A token of the admin API belongs to nobody: the row then has no person, and names the credential.
	const byToken = e.userId === null || (named === null && BY_ADMIN.test(e.action));
	return {
		subject,
		actor: subject === e.userId ? null : e.userId,
		token: byToken ? (id('token_id') ?? id('admin_token') ?? id('admin_token_id')) : null
	};
}

/**
 * Who did it when that is not a person: the credential of the admin API (by its name, else its short id; a password
 * session has no name of its own), or the identity provider that synced someone's groups at sign-in.
 */
export function actorOf(e: Pick<AuditEntry, 'action' | 'userId' | 'payload'>, t: Bundle = pt): string {
	const p = payloadOf(e);
	if (e.action === 'group.idp_sync') return typeof p.provider === 'string' ? p.provider : '';
	const { token } = partiesOf(e);
	if (token === null && !e.action.startsWith('admin.') && !(e.userId === null && p.actor === 'admin')) return '';
	const name = typeof p.token_name === 'string' ? p.token_name : e.userId === null && token ? shortId(token) : 'session';
	return name === 'session' ? t.auditLabels.actor.admin : fmt(t.auditLabels.actor.adminNamed, { name });
}

/** A short human target from the payload: a username, a member of another server, a slug, a peer. */
export function targetOf(e: Pick<AuditEntry, 'payload'>): string {
	const p = payloadOf(e);
	for (const k of ['username', 'member_key', 'slug', 'vault_slug', 'target_token_name', 'peer_url']) {
		if (typeof p[k] === 'string' && p[k]) return p[k] as string;
	}
	return '';
}

// ---- filters -----------------------------------------------------------------------

/** Brasília time has had no daylight saving since 2019: a day in the filter is a day at -03:00. */
const OFFSET = '-03:00';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function validDay(raw: string): boolean {
	if (!DAY.test(raw)) return false;
	const t = Date.parse(`${raw}T00:00:00${OFFSET}`);
	return !Number.isNaN(t) && new Date(t + 3 * 3600_000).toISOString().slice(0, 10) === raw;
}

function nextDay(raw: string): string {
	const t = Date.parse(`${raw}T00:00:00Z`) + 24 * 3600_000;
	return new Date(t).toISOString().slice(0, 10);
}

export interface AuditFilters {
	scope: 'all' | 'admin';
	/** A user id, or a username still to be resolved. */
	user: string;
	/** A vault id, or a slug still to be resolved. */
	vault: string;
	action: string;
	from: string;
	to: string;
}

export interface ParsedAuditFilters extends AuditFilters {
	before?: number;
	since?: string;
	until?: string;
	invalid: string[];
}

const NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/** The filters from the query string; anything malformed is dropped and named, so a bad link still shows the log. */
export function filtersOf(url: URL): ParsedAuditFilters {
	const invalid: string[] = [];
	const q = url.searchParams;
	const scope = q.get('escopo') === 'admin' ? 'admin' : 'all';
	const ref = (name: string) => {
		const raw = (q.get(name) ?? '').trim().toLowerCase();
		if (raw === '') return '';
		if (isUUID(raw) || NAME.test(raw)) return raw;
		invalid.push(name);
		return '';
	};
	const user = ref('usuario');
	const vault = ref('cofre');
	let action = (q.get('acao') ?? '').trim();
	if (action && !isAuditAction(action)) {
		invalid.push('acao');
		action = '';
	}
	const day = (name: string) => {
		const raw = (q.get(name) ?? '').trim();
		if (raw === '') return '';
		if (validDay(raw)) return raw;
		invalid.push(name);
		return '';
	};
	let from = day('de');
	let to = day('ate');
	if (from && to && to < from) {
		invalid.push('ate');
		to = '';
	}
	const n = Number(q.get('antes'));
	const before = Number.isSafeInteger(n) && n > 0 ? n : undefined;
	return {
		scope,
		user,
		vault,
		action,
		from,
		to,
		before,
		since: from ? `${from}T00:00:00${OFFSET}` : undefined,
		until: to ? `${nextDay(to)}T00:00:00${OFFSET}` : undefined,
		invalid
	};
}

/** The query string of the current filters (no cursor), for the export link and the pager. */
export function filterQuery(f: AuditFilters): string {
	const q = new URLSearchParams();
	if (f.scope === 'admin') q.set('escopo', 'admin');
	if (f.user) q.set('usuario', f.user);
	if (f.vault) q.set('cofre', f.vault);
	if (f.action) q.set('acao', f.action);
	if (f.from) q.set('de', f.from);
	if (f.to) q.set('ate', f.to);
	return q.toString();
}

/** The name of a filter field in the active language ("user", "start date"...). */
export function invalidLabel(field: string, t: Bundle = pt): string {
	const labels: Record<string, string> = t.auditLabels.invalid;
	return labels[field] ?? field;
}

// ---- CSV ---------------------------------------------------------------------------

/**
 * One CSV cell. Quotes always; a value a spreadsheet would run as a formula (=, +, -, @, tab, CR) gets a leading
 * apostrophe, so an attacker-chosen username or user agent can't become a formula on the operator's machine.
 */
export function csvCell(value: string | number | null | undefined): string {
	let s = value === null || value === undefined ? '' : String(value);
	if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
	return `"${s.replace(/"/g, '""')}"`;
}

export const CSV_HEADER = ['id', 'created_at', 'action', 'label', 'user_id', 'vault_id', 'ip', 'user_agent', 'payload'];

export function csvRow(e: AuditEntry, t: Bundle = pt): string {
	return [
		e.id,
		e.createdAt,
		e.action,
		actionLabel(e.action, t),
		e.userId,
		e.vaultId,
		e.ip,
		e.userAgent,
		e.payload === null ? '' : JSON.stringify(e.payload)
	]
		.map(csvCell)
		.join(',');
}
