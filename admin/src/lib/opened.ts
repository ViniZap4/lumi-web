// A line that opens in place is also a link (`?linha=<id>`): the server renders it open, so it works without JavaScript.
// With it, a plain click opens the line where it is and the address stays.
export const LINE_PARAM = 'linha';

type At = Pick<URL, 'pathname' | 'search'>;
export const openedIn = (url: At): string | null => new URLSearchParams(url.search).get(LINE_PARAM);

/** The address with this line open, or with none when it already is. */
export function lineHref(url: At, id: string, isOpen: boolean): string {
	const q = new URLSearchParams(url.search);
	q.delete(LINE_PARAM);
	if (!isOpen) q.set(LINE_PARAM, id);
	const s = q.toString();
	return `${url.pathname}${s ? `?${s}` : ''}${isOpen ? '' : `#line-${id}`}`;
}

/** With a modifier it is a link like any other. */
export const plainClick = (e: MouseEvent): boolean => !(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey);
