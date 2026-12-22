import { isCurrent } from './nav.ts';

// Areas whose list stays beside the page it opened. The list keeps its search, filter and page in the address:
// `/usuarios?busca=ana`; beside a person the same words travel in one parameter, because that page has a search of its
// own: `/usuarios/<id>?lista=busca%3Dana`.

const SPLIT = ['/usuarios', '/grupos', '/cofres'] as const;
export const LIST_PARAM = 'lista';
const MAX = 600;

/** The list a path belongs to, when that list has a place beside its pages. */
export function splitOf(pathname: string): string | null {
	return SPLIT.find((root) => isCurrent(root, pathname)) ?? null;
}

/** The address the list reads its search from: its own page's, or what a page beside it carries. */
export function listAddress(url: URL, onList: boolean): URL {
	if (onList) return url;
	const raw = url.searchParams.get(LIST_PARAM) ?? '';
	const out = new URL('http://list/');
	if (raw.length <= MAX) out.search = raw;
	return out;
}

/** A list's address without the empty words, in a fixed order: `busca=ana&estado=locked`. */
export function listQuery(words: Readonly<Record<string, string | null | undefined>>): string {
	const q = new URLSearchParams();
	for (const [name, value] of Object.entries(words)) if (value) q.set(name, value);
	return q.toString();
}

export const withQuery = (path: string, query: string): string => (query ? `${path}?${query}` : path);

/** A page opened from a list, which keeps what the list was showing. */
export const besideHref = (path: string, query: string): string => (query ? `${path}?${LIST_PARAM}=${encodeURIComponent(query)}` : path);
