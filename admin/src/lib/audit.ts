import { type AuditEntry, isAuditAction, isUUID } from './admin.ts';
import { shortId } from './format.ts';
import { fmt } from './i18n/format.ts';
import { type Bundle, pt } from './i18n/index.ts';
import { parts } from './i18n/slots.ts';

/** The label of an action in the active language; actions without one show raw (they are identifiers, never translated). */
export function actionLabel(action: string, t: Bundle = pt): string {
	const labels: Record<string, string> = t.auditLabels.actions;
	return labels[action] ?? action;
}

export type ActionTone = 'admin' | 'alert' | 'auth' | 'neutral';

export function actionTone(action: string): ActionTone {
	if (action.endsWith('login_failed') || action.endsWith('verify_failed')) return 'alert';
	if (action.startsWith('admin.')) return 'admin';
	if (action.startsWith('auth.')) return 'auth';
	if (action.endsWith('.delete') || action.endsWith('.revoke')) return 'alert';
	return 'neutral';
}

const ACCESS = new RegExp(
	[
		'^(member|grant|role|group|org|idp|policy|folder\\.rule|invite|exchange_client|agent_token|calendar_token|publish)\\.',
		'^ai_policy\\.set$',
		'^federation\\.(trust\\.|(invite|accept|revoke|files_set)$)',
		'^auth\\.(register|sso\\.(provision|link|unlink)|mfa\\.(reset|remove))$',
		'^admin\\.(user\\.(create|disable|enable|unlock|delete|server_admin|password|identity_prelink)$|token\\.|federation\\.|vault\\.delete$|invite\\.revoke$)',
		'^sso\\.request\\.(approve|link|block|unblock|delete)$',
		'^vault\\.(transfer|owner_auto_transfer|kind_change|read_only|federate)$'
	].join('|')
);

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

/** What the server leaves in a payload where an erased person's name was (LGPD): nobody's name. */
const REDACTED = '<redacted>';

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
		if (typeof p[k] === 'string' && p[k] && p[k] !== REDACTED) return p[k] as string;
	}
	return '';
}

// ---- sentences ---------------------------------------------------------------------

/** Names resolved for the ids of some audit rows, read when they are shown and never written back (LGPD). */
export interface AuditNames {
	readonly people: Readonly<Record<string, string>>;
	/** The username of each person in `people`: a display name is free text and can copy someone else's. */
	readonly handles?: Readonly<Record<string, string>>;
	/** People whose name reads the same as another's here: their @username goes with the name. */
	readonly alike?: readonly string[];
	readonly books: Readonly<Record<string, string>>;
	readonly groups: Readonly<Record<string, string>>;
}
export const NO_NAMES: AuditNames = { people: {}, books: {}, groups: {} };

/** An audit row with its parties worked out (`partiesOf`, plus the person behind a panel session). */
export interface AuditRow extends AuditEntry {
	readonly subject: string | null;
	readonly by: string | null;
	/** The name of the admin API token that did it. */
	readonly credential: string | null;
}

export interface Word {
	readonly text: string;
	/** A name: set apart from the sentence, with where it leads when that still exists. */
	readonly name?: true;
	readonly href?: string;
	/** A person's @username. */
	readonly title?: string;
}

/** A person's name as the log shows it, with the @username when the name alone could be someone else's, or carries an "@" of its own. */
export function personName(names: AuditNames, id: string): string | undefined {
	const [name, handle] = [names.people[id], names.handles?.[id]];
	return name && handle && (names.alike?.includes(id) || name.normalize('NFKC').includes('@')) ? `${name} (@${handle})` : name;
}

/** A name without the characters that force a writing direction: one of them would also turn the @username after it around. */
export const steady = (name: string): string => name.replace(/[\u202a-\u202e\u2066-\u2069]/g, '');

/** What the names in a row's sentence are. A missing one is undefined, never invented. */
function slotsOf(e: AuditRow, names: AuditNames, t: Bundle): Record<string, Word | undefined> {
	const p = payloadOf(e);
	const str = (...keys: string[]) => keys.map((k) => p[k]).find((v): v is string => typeof v === 'string' && v !== '' && v !== REDACTED);
	const word = (text: string | undefined, href?: string): Word | undefined => (text ? { text: steady(text), name: true, href } : undefined);
	const label = (table: Record<string, string>, v: string | undefined) => word(v && (table[v] ?? v));
	const feed = t.components.feed;
	const person = (id: string | null): Word | undefined => {
		if (!id) return undefined;
		const handle = names.handles?.[id];
		return { text: personName(names, id) ?? fmt(feed.user, { id: shortId(id) }), name: true as const, href: `/usuarios/${id}`, title: handle && `@${handle}` };
	};
	const groupId = str('group_id', 'group') ?? (p.subject_kind === 'group' ? str('subject_id') : undefined);
	const group = groupId && isUUID(groupId)
		? word(names.groups[groupId.toLowerCase()] ?? str('name', 'slug') ?? fmt(feed.group, { id: shortId(groupId) }), `/grupos/${groupId.toLowerCase()}`)
		: undefined;
	// A deleted account or book is only a name in the row: nothing to open.
	const gone = /^(admin\.)?vault\./.test(e.action) ? str('name', 'slug') : undefined;
	const book = !e.vaultId
		? word(str('vault_slug') ?? gone)
		: !names.books[e.vaultId] && gone
			? word(gone)
			: word(names.books[e.vaultId] ?? fmt(feed.vault, { id: shortId(e.vaultId) }), `/cofres/${e.vaultId}`);
	const key = str('key');
	const policies: Record<string, string> = t.auditSay.policies;
	const values = key ? (t.policies.values as Record<string, Record<string, string>>)[key] : undefined;
	const value = typeof p.new === 'number' ? String(p.new) : str('new');
	return {
		who: person(e.by) ?? word(e.credential ? fmt(t.auditLabels.actor.adminNamed, { name: e.credential }) : actorOf(e, t)),
		person: e.subject && !names.people[e.subject] && str('username') ? word(str('username')) : (person(e.subject) ?? word(str('username', 'member_key'))),
		book,
		group,
		holder: p.subject_kind === 'org' ? word(t.auditSay.org) : group,
		role: word(str('role_new', 'role', 'role_name')),
		orgRole: label(t.org.roles, str('new')),
		groupRole: label(t.groups.roles, str('role')),
		oldGroupRole: label(t.groups.roles, str('old_role')),
		provider: word(str('provider')),
		policy: word(key && (policies[key] ?? key)),
		value: word(value && (values?.[value] ?? value)),
		token: word(str('target_token_name')),
		peer: word(str('peer_url')),
		folder: word(str('prefix'))
	};
}

/** Fills one form of a sentence: null when a name it needs is not known. */
function fill(form: string, slots: Record<string, Word | undefined>): Word[] | null {
	const out: Word[] = [];
	for (const piece of form.split(/(\[[^\]]*\])/).filter(Boolean)) {
		const optional = piece.startsWith('[');
		const words = parts(optional ? piece.slice(1, -1) : piece).map((w): Word | undefined => ('text' in w ? { text: w.text } : slots[w.slot]));
		if (words.every((w) => w !== undefined)) out.push(...words);
		else if (!optional) return null;
	}
	return out;
}

const capital = (words: Word[]): Word[] =>
	words.map((w, n) => (n === 0 && w.name && !w.href ? { ...w, text: w.text.charAt(0).toUpperCase() + w.text.slice(1) } : w));

/** The forms of a sentence that fit a row better than the plain one, best first; an action has only some of them. */
function variantsOf(e: AuditRow, names: AuditNames, known: boolean): string[] {
	const p = payloadOf(e);
	const out: string[] = [];
	if (p.declined === true) out.push('declined');
	if (p.old_role) out.push('raised');
	if (p.fs_error) out.push('kept');
	// With the actor's account erased the row alone cannot tell; only accepting an invite is always one's own act.
	if (p.via === 'invite' || (e.subject !== null && e.userId === e.subject)) out.push('self');
	else if (!known && e.subject && !names.people[e.subject]) out.push('unknown');
	return out;
}

/** An audit row as a sentence. An action without one shows its label and whatever names the row has. */
export function sentenceOf(e: AuditRow, names: AuditNames = NO_NAMES, t: Bundle = pt): Word[] {
	const all: Record<string, string> = t.auditSay.sentences;
	const slots = slotsOf(e, names, t);
	const enabled = payloadOf(e).enabled;
	const variant = variantsOf(e, names, !!slots.who).map((v) => all[`${e.action}.${v}`]).find(Boolean);
	const template = variant ?? all[e.action] ?? all[`${e.action}.${enabled === true ? 'on' : enabled === false ? 'off' : ''}`];
	for (const form of template?.split(' | ') ?? []) {
		const words = fill(form, slots);
		if (words) return capital(words);
	}
	const rest = [slots.person, slots.book ?? slots.group, slots.person || slots.book ? undefined : word(targetOf(e))].filter((w) => w !== undefined);
	const by = slots.who && slots.who.href !== slots.person?.href ? parts(t.auditSay.by).map((w): Word => ('text' in w ? { text: w.text } : slots.who!)) : [];
	return [{ text: actionLabel(e.action, t) }, ...rest.flatMap((w) => [{ text: ' · ' }, w]), ...by];
}
const word = (text: string): Word | undefined => (text ? { text: steady(text), name: true } : undefined);

export const sentenceText = (words: readonly Word[]): string => words.map((w) => w.text).join('');

/** The page a row is about: the book, else the person or group it names. */
export function aboutOf(words: readonly Word[]): string | undefined {
	const hrefs = words.flatMap((w) => (w.href ? [w.href] : []));
	return hrefs.find((h) => h.startsWith('/cofres/')) ?? hrefs[hrefs.length - 1];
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
	/** `access`: only what changes who gets in (`accessChanges`); the panel picks those rows itself. */
	scope: 'all' | 'admin' | 'access';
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
	const scope = q.get('escopo') === 'admin' ? 'admin' : q.get('escopo') === 'access' ? 'access' : 'all';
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
	if (f.scope !== 'all') q.set('escopo', f.scope);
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
