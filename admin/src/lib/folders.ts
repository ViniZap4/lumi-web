/**
 * Restricted folders on the book page, read-only (SPEC-ENTERPRISE §8.9). The admin API sends prefixes, subjects and
 * counts, never a note path below a prefix; this module only names the subjects for reading.
 */
import type { FolderACL, FolderRule } from './enterprise.ts';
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

export interface SubjectNames {
	readonly users: ReadonlyMap<string, string>;
	readonly groups: ReadonlyMap<string, string>;
	/** The label of the whole organization. */
	readonly org: string;
}

/** A subject's name: the username or group name the page already loaded, else a short id; the org by its label. */
export function subjectName(a: FolderACL, names: SubjectNames): string {
	if (a.subjectKind === 'org' || a.subjectId === null) return names.org;
	const map = a.subjectKind === 'user' ? names.users : names.groups;
	return map.get(a.subjectId) ?? shortId(a.subjectId);
}
