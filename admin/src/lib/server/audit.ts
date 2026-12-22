import { type AdminClient, type AuditEntry, type AuditPage, type AuditQuery, isUUID } from '../admin.ts';
import { type AuditNames, type AuditRow, type ParsedAuditFilters, accessChanges, actionFilters, partiesOf, steady } from '../audit.ts';
import type { Bundle } from '../i18n/index.ts';

export interface ResolvedFilters {
	query: AuditQuery;
	/** Names shown next to the filters (the username or slug the id belongs to). */
	userLabel: string | null;
	vaultLabel: string | null;
	/** A username or slug that matched nothing: the log would be empty, so the API isn't asked. */
	unknown: string[];
}

/**
 * Turns the page filters into an API query. A username or slug becomes its id through the search routes (exact
 * match only); an id is used as is and named when the lookup finds it.
 */
export async function resolveFilters(api: AdminClient, f: ParsedAuditFilters): Promise<ResolvedFilters> {
	const unknown: string[] = [];
	let user: string | undefined;
	let userLabel: string | null = null;
	if (f.user) {
		if (isUUID(f.user)) {
			user = f.user;
			userLabel = await api.user(f.user).then((u) => u.username, () => null);
		} else {
			const page = await api.users({ q: f.user, limit: 200 });
			const hit = page.items.find((u) => u.username === f.user);
			if (hit) {
				user = hit.id;
				userLabel = hit.username;
			} else unknown.push('usuario');
		}
	}
	let vault: string | undefined;
	let vaultLabel: string | null = null;
	if (f.vault) {
		if (isUUID(f.vault)) {
			vault = f.vault;
			vaultLabel = await api.vault(f.vault).then((v) => v.slug, () => null);
		} else {
			const page = await api.vaults({ q: f.vault, limit: 200 });
			const hit = page.items.find((v) => v.slug === f.vault);
			if (hit) {
				vault = hit.id;
				vaultLabel = hit.slug;
			} else unknown.push('cofre');
		}
	}
	return {
		query: {
			scope: f.scope === 'admin' ? 'admin' : 'all',
			user,
			vault,
			action: f.action || undefined,
			since: f.since,
			until: f.until
		},
		userLabel,
		vaultLabel,
		unknown
	};
}

/** At most this many people or books are looked up one by one when the first page of each list does not have them. */
const MAX_LOOKUPS = 12;

export interface NamedRows {
	rows: AuditRow[];
	names: AuditNames;
}

/**
 * The rows with who did what to whom, and the names of the people, books and groups in them. The audit log carries ids
 * only; the names are read now and go nowhere else. What cannot be read keeps its short id.
 */
export async function nameRows(api: AdminClient, entries: readonly AuditEntry[]): Promise<NamedRows> {
	if (entries.length === 0) return { rows: [], names: { people: {}, books: {}, groups: {} } };
	const quiet = <T>(p: Promise<T>): Promise<T | null> => p.catch(() => null);
	const parties = entries.map((e) => partiesOf(e));
	const groupIds = new Set(entries.flatMap((e) => groupRefs(e.payload)));
	const [users, vaults, tokens, groups] = await Promise.all([
		quiet(api.users({ limit: 200 })),
		entries.some((e) => e.vaultId) ? quiet(api.vaults({ limit: 200 })) : null,
		parties.some((p) => p.token) ? quiet(api.tokens({ limit: 200 })) : null,
		groupIds.size ? quiet(api.groups()) : null
	]);
	const sessions = new Map((tokens?.items ?? []).flatMap((t): [string, string][] => (t.user ? [[t.id, t.user.id]] : [])));
	const credentials = new Map((tokens?.items ?? []).flatMap((t): [string, string][] => (t.user ? [] : [[t.id, t.name]])));
	const rows = entries.map((e, n): AuditRow => {
		const { subject, actor, token } = parties[n];
		const by = actor ?? (token === null ? null : (sessions.get(token) ?? null));
		return { ...e, subject, by: by === subject && !e.action.startsWith('admin.') ? null : by, credential: (token && credentials.get(token)) || null };
	});
	const people = pick(new Map((users?.items ?? []).map((u) => [u.id, u.displayName || u.username])), rows.flatMap((r) => [r.subject, r.by]));
	const handles = pick(new Map((users?.items ?? []).map((u) => [u.id, u.username])), rows.flatMap((r) => [r.subject, r.by])).found;
	const books = pick(new Map((vaults?.items ?? []).map((v) => [v.id, v.name || v.slug])), rows.map((r) => r.vaultId));
	// Only a list that was cut short can be missing someone who still exists.
	await Promise.all([
		...(users?.more ? people.missing : []).slice(0, MAX_LOOKUPS).map(async (id) => {
			const u = await quiet(api.user(id));
			if (!u) return;
			people.found[id] = steady(u.displayName || u.username);
			handles[id] = u.username;
		}),
		...(vaults?.more ? books.missing : []).slice(0, MAX_LOOKUPS).map(async (id) => {
			const v = await quiet(api.vault(id));
			if (v) books.found[id] = steady(v.name || v.slug);
		})
	]);
	return { rows, names: { people: people.found, handles, alike: alike(people.found), books: books.found, groups: pick(new Map((groups ?? []).map((g) => [g.id, g.name])), [...groupIds]).found } };
}

/** A name as the eye reads it: without case, spacing or invisible marks. */
const readAs = (name: string) => name.normalize('NFKC').replace(/[\p{Cf}\p{Cc}\s@]/gu, '').toLowerCase();

/** The people whose name reads the same as someone else's in the same list. */
function alike(people: Readonly<Record<string, string>>): string[] {
	const seen = new Map<string, string[]>();
	for (const [id, name] of Object.entries(people)) seen.set(readAs(name), [...(seen.get(readAs(name)) ?? []), id]);
	return [...seen.values()].filter((ids) => ids.length > 1).flat();
}

function groupRefs(payload: unknown): string[] {
	if (typeof payload !== 'object' || payload === null) return [];
	const p = payload as Record<string, unknown>;
	return [p.group_id, p.group, p.subject_kind === 'group' ? p.subject_id : null].filter((v): v is string => typeof v === 'string' && isUUID(v)).map((v) => v.toLowerCase());
}

/** Only the names these ids need reach the page. */
function pick(all: Map<string, string>, ids: readonly (string | null)[]): { found: Record<string, string>; missing: string[] } {
	const found: Record<string, string> = {};
	const missing: string[] = [];
	for (const id of new Set(ids)) {
		if (!id) continue;
		const name = all.get(id);
		if (name) found[id] = steady(name);
		else missing.push(id);
	}
	return { found, missing };
}

const SCAN_PAGE = 100;
/** How many pages of the log one page of access changes may read. */
export const SCAN_PAGES = 5;

/** The newest access changes that match `query`. A busy server buries them, so it looks back a few pages. */
export async function scanAccess(api: AdminClient, query: AuditQuery, want: number, pages = SCAN_PAGES): Promise<AuditPage & { scanned: number }> {
	const entries: AuditEntry[] = [];
	let scanned = 0;
	let before = query.before;
	for (let n = 0; n < pages; n++) {
		const page = await api.audit({ ...query, before, limit: SCAN_PAGE });
		const found = accessChanges(page.entries);
		const room = want - entries.length;
		entries.push(...found.slice(0, room));
		scanned += page.entries.length;
		if (found.length > room) return { entries, more: true, next: String(entries[entries.length - 1].id), scanned };
		if (!page.more || page.entries.length === 0) return { entries, more: false, next: null, scanned };
		before = page.entries[page.entries.length - 1].id;
		if (entries.length === want) break;
	}
	return { entries, more: true, next: String(before), scanned };
}

export interface Suggestion {
	readonly kind: 'user' | 'vault' | 'action';
	readonly label: string;
	/** A person's @username or a book's slug. */
	readonly id: string;
	readonly param: 'usuario' | 'cofre' | 'acao';
	readonly value: string;
}

/** What one search text of the audit page may mean: people, books and kinds of action. An exact name stands alone. */
export async function suggest(api: AdminClient, text: string, t: Bundle): Promise<Suggestion[]> {
	const q = text.trim().toLowerCase().replace(/^@/, '');
	if (!q) return [];
	const [users, vaults] = await Promise.all([api.users({ q, limit: 6 }), api.vaults({ q, limit: 6 })]);
	const out: Suggestion[] = [
		...users.items.map((u): Suggestion => ({ kind: 'user', label: u.displayName || u.username, id: `@${u.username}`, param: 'usuario', value: u.id })),
		...vaults.items.map((v): Suggestion => ({ kind: 'vault', label: v.name || v.slug, id: v.slug, param: 'cofre', value: v.id })),
		...actionFilters(t).filter((a) => a.value && a.label.toLowerCase().includes(q)).map((a): Suggestion => ({ kind: 'action', label: a.label, id: a.value, param: 'acao', value: a.value }))
	];
	// A username or slug belongs to one account or book; two people may carry the same name.
	for (const same of [(x: Suggestion) => x.id.replace(/^@/, '') === q, (x: Suggestion) => x.label.toLowerCase() === q]) {
		const exact = out.filter(same);
		if (exact.length === 1) return exact;
	}
	return out;
}
