/**
 * Restricted folders on the book page (SPEC-ENTERPRISE §8.9). The admin API sends prefixes, subjects and counts, never
 * a note path below a prefix. This module names the subjects for reading and reads the rule form (create, add a
 * manager) into the body of `PUT /admin/v1/vaults/{id}/folders`; the server stays the authority on every rule.
 */
import type { FolderACLInput } from './admin.ts';
import type { BookKind, FolderACL, FolderLevel, FolderRule, LocalFolderSubject } from './enterprise.ts';
import { shortId } from './format.ts';

/** What the section shows: the rules, a personal book (metadata only, §7.1), an older server (404) or an error. */
export type FolderState =
	| { readonly state: 'ok'; readonly rules: FolderRule[] }
	| { readonly state: 'personal' }
	| { readonly state: 'unavailable' }
	| { readonly state: 'error' };

export function folderStateOf(rules: FolderRule[] | null): FolderState {
	return rules === null ? { state: 'unavailable' } : { state: 'ok', rules };
}

/**
 * Whether the panel may write a book's rules (admin-v1.yaml, LUMI-351). Only group and org books take admin writes:
 * a personal book is metadata only (404), a standard book belongs to its owner and the managers (409 `book_kind`),
 * and a one-way mirror takes no writes at all (403 `mirror_read_only`). The last three are read-only states, never
 * errors. A book of a server without an organization has no kind and is a standard book there.
 */
export type FolderWrites = 'ok' | 'standard' | 'personal' | 'mirror';

export function folderWrites(kind: BookKind | null, mirror: boolean): FolderWrites {
	if (kind === 'personal') return 'personal';
	if (mirror) return 'mirror';
	return kind === 'group' || kind === 'org' ? 'ok' : 'standard';
}

/** A book that follows a one-way mirror: its home owns every write. */
export function isMirror(vault: { readonly federation: { readonly role: string; readonly mode: string } | null }): boolean {
	return vault.federation?.mode === 'mirror' && vault.federation.role === 'follower';
}

export interface SubjectNames {
	readonly users: ReadonlyMap<string, string>;
	readonly groups: ReadonlyMap<string, string>;
	/** The label of the whole organization. */
	readonly org: string;
}

/** A subject's name: the username or group name the page already loaded, else a short id; the org by its label. */
export function subjectName(a: FolderACL, names: SubjectNames): string {
	if (a.subjectRef !== null) return a.subjectRef;
	if (a.subjectKind === 'org' || a.subjectId === null) return names.org;
	const map = a.subjectKind === 'user' ? names.users : names.groups;
	return map.get(a.subjectId) ?? shortId(a.subjectId);
}

// ---- the rule form ----------------------------------------------------------------------

/** The most rows an allow-list may hold (PubFolderACL maxItems). */
export const MAX_ACL_ROWS = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const KINDS: readonly LocalFolderSubject[] = ['user', 'group', 'org'];
const LEVELS: readonly FolderLevel[] = ['read', 'write'];

/** Why a rule form was refused before it reached the server. */
export type RuleFormError = 'prefix' | 'acl' | 'empty' | 'duplicate' | 'noManager';

/**
 * A folder path as the server stores it (§8.2): segments joined by "/", ending in "/". Leading "./" or "/" and doubled
 * slashes are dropped; "..", "." segments, control characters and over-long paths are refused (null). The server
 * normalises again and answers `422 invalid_prefix` for anything else.
 */
export function normalizePrefix(raw: string): string | null {
	const trimmed = raw.normalize('NFC').trim();
	if (trimmed === '' || trimmed.length > 512 || /[\u0000-\u001f\u007f\\]/.test(trimmed)) return null;
	const parts = trimmed.split('/').filter((p) => p !== '');
	if (parts.length === 0 || parts.some((p) => p === '.' || p === '..' || p.trim() !== p)) return null;
	return `${parts.join('/')}/`;
}

/**
 * Reads the allow-list rows of the rule form: repeated `acl_kind`, `acl_subject` and `acl_level` fields, in order.
 * Every row is checked: a known kind, a UUID for people and groups, a known level, no subject twice, at most 200 rows,
 * at least one row and at least one `write` row (a rule without a manager is always refused as `rule_lockout`).
 */
export function readACL(data: FormData): { acl: FolderACLInput[] } | { error: RuleFormError } {
	const kinds = data.getAll('acl_kind');
	const subjects = data.getAll('acl_subject');
	const levels = data.getAll('acl_level');
	if (kinds.length !== levels.length || kinds.length > MAX_ACL_ROWS) return { error: 'acl' };
	if (kinds.length === 0) return { error: 'empty' };
	const seen = new Set<string>();
	const acl: FolderACLInput[] = [];
	for (let n = 0; n < kinds.length; n++) {
		const kind = kinds[n];
		const level = levels[n];
		const subject = typeof subjects[n] === 'string' ? (subjects[n] as string).trim().toLowerCase() : '';
		if (typeof kind !== 'string' || !(KINDS as readonly string[]).includes(kind)) return { error: 'acl' };
		if (typeof level !== 'string' || !(LEVELS as readonly string[]).includes(level)) return { error: 'acl' };
		const k = kind as LocalFolderSubject;
		if (k !== 'org' && !UUID.test(subject)) return { error: 'acl' };
		const key = k === 'org' ? 'org' : `${k}:${subject}`;
		if (seen.has(key)) return { error: 'duplicate' };
		seen.add(key);
		acl.push({ subjectKind: k, subjectId: k === 'org' ? null : subject, level: level as FolderLevel });
	}
	if (!acl.some((a) => a.level === 'write')) return { error: 'noManager' };
	return { acl };
}

/** A form row, as the create dialog keeps it while the person builds the list. */
export interface ACLRow {
	kind: LocalFolderSubject;
	subject: string;
	level: FolderLevel;
}

/** The rows of a rule as form rows (local subjects only); a new rule starts with one empty manager row. */
export function rowsOf(rule: FolderRule | null): ACLRow[] {
	if (!rule || rule.acl.length === 0) return [{ kind: 'user', subject: '', level: 'write' }];
	return rule.acl.flatMap((a) =>
		a.subjectKind === 'user' || a.subjectKind === 'group' || a.subjectKind === 'org'
			? [{ kind: a.subjectKind, subject: a.subjectId ?? '', level: a.level }]
			: []
	);
}

/** Managers of a rule: its write-level subjects (§8.2). */
export function managers(rule: FolderRule): FolderACL[] {
	return rule.acl.filter((a) => a.level === 'write');
}
