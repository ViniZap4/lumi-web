// DOM helpers for the keyboard layer: rows, the cursor, row/page actions and the client-side filter. Pure functions over
// a root so they can be tested in jsdom. Nothing here submits anything: an action is a `[data-key]` element the page
// itself marked, and the layer only clicks it after the inline confirm (or when it merely opens the page's own dialog).

import type { AdminContext } from './keymap.ts';

export const MAIN = '#conteudo';

/** How a marked element may be driven from the keyboard. */
export type ActionMode = 'confirm' | 'opens' | 'safe';

export interface FoundAction {
	readonly el: HTMLElement;
	readonly mode: ActionMode;
}

/** The context a path belongs to: the audit log, a detail page (`/usuarios/:id`) or a list. */
export function contextOf(pathname: string): AdminContext {
	if (pathname === '/auditoria' || pathname.startsWith('/auditoria/')) return 'admin.audit';
	return pathname.split('/').filter(Boolean).length > 1 ? 'admin.detail' : 'admin.list';
}

/** `/usuarios/x` -> `/usuarios`; a top-level path has no parent. */
export function parentPath(pathname: string): string | null {
	const parts = pathname.split('/').filter(Boolean);
	return parts.length > 1 ? `/${parts.slice(0, -1).join('/')}` : null;
}

/** Table rows of the page content that are on screen (not filtered out). */
export function rowsOf(root: ParentNode = document): HTMLElement[] {
	return Array.from(root.querySelectorAll<HTMLElement>(`${MAIN} tbody tr`)).filter((r) => !r.hidden && !folded(r));
}
/** A row inside a closed <details> is not on screen: no cursor, no key reaches it. */
const folded = (r: HTMLElement) => r.closest('details:not([open])') !== null;

/** What a row is about: its `data-kind` in a table that mixes them, else the table it is in. */
export function rowKind(row: HTMLElement): string {
	const tables = Array.from(document.querySelectorAll(`${MAIN} table`));
	return row.dataset.kind ?? row.closest('section')?.getAttribute('aria-labelledby') ?? `table ${tables.indexOf(row.closest('table')!)}`;
}

export const CURSOR_ATTR = 'data-cursor';

export function cursorRow(root: ParentNode = document): HTMLElement | null {
	const row = root.querySelector<HTMLElement>(`${MAIN} tr[${CURSOR_ATTR}]`);
	return row && !folded(row) ? row : null;
}

/** Move the cursor to a row (or clear it with null): one row at a time carries `data-cursor` and `aria-selected`. */
export function setCursor(root: ParentNode, row: HTMLElement | null): void {
	for (const r of Array.from(root.querySelectorAll<HTMLElement>(`${MAIN} tr[${CURSOR_ATTR}]`))) {
		r.removeAttribute(CURSOR_ATTR);
		r.removeAttribute('aria-selected');
	}
	if (row) {
		row.setAttribute(CURSOR_ATTR, '');
		row.setAttribute('aria-selected', 'true');
	}
}

/** The index a cursor motion lands on: clamped to the list, `from` null starts before the first row. */
export function moveIndex(from: number | null, delta: number, length: number): number {
	if (length <= 0) return -1;
	const base = from === null ? (delta > 0 ? -1 : length) : from;
	return Math.max(0, Math.min(length - 1, base + delta));
}

/**
 * The element a row/page key drives. A row with the cursor looks inside the row first; the page level is the elements
 * outside any table row. Only elements the page marked with one of the three markers are ever returned:
 * `data-confirm` (the layer asks first, then clicks), `data-opens-confirm` (a click opens the page's own confirm
 * dialog), `data-safe` (read-only, such as a CSV download). With the cursor on a row, the page answers only with a
 * `data-safe` control: `d` on a person who cannot be removed must not offer to delete the whole book.
 */
export function findAction(root: ParentNode, row: HTMLElement | null, letter: string): FoundAction | null {
	const sel = `[data-key~="${letter}"]`;
	const inRow = row ? Array.from(row.querySelectorAll<HTMLElement>(sel)) : [];
	const page = Array.from(root.querySelectorAll<HTMLElement>(`${MAIN} ${sel}`)).filter((el) => !el.closest('tbody tr') && (!row || el.hasAttribute('data-safe')));
	for (const el of [...inRow, ...page]) {
		if ((el as HTMLButtonElement).disabled) continue;
		if (el.hasAttribute('data-confirm')) return { el, mode: 'confirm' };
		if (el.hasAttribute('data-opens-confirm')) return { el, mode: 'opens' };
		if (el.hasAttribute('data-safe')) return { el, mode: 'safe' };
	}
	return null;
}

/** Keys that belong to the page wherever the row cursor is (SPEC-KEYMAP §4.6, "Page keys"). */
export const PAGE_KEYS = ['a', 'm'] as const;

/** Letters of the row/page actions this screen offers (legend, help and palette show only those). */
export function actionLetters(root: ParentNode, row: HTMLElement | null): string[] {
	const out = new Set<string>();
	for (const letter of ['d', 'r', 'e', 'u', 'x']) if (findAction(root, row, letter)) out.add(letter);
	for (const letter of PAGE_KEYS) if (findAction(root, null, letter)) out.add(letter);
	return [...out];
}

export function textOf(el: Element | null | undefined): string {
	const label = el?.getAttribute('aria-label');
	if (label) return label;
	// The key drawn on a button is not part of its name.
	const copy = el?.cloneNode(true) as Element | undefined;
	copy?.querySelectorAll('[aria-hidden="true"]').forEach((x) => x.remove());
	return (copy?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** What a row is called in a confirm: its first cell. */
export function rowSubject(row: HTMLElement | null, root: ParentNode = document): string {
	if (row) return textOf(row.querySelector('td.primary') ?? row.querySelector('td'));
	return textOf(root.querySelector(`${MAIN} h1`));
}

/** The id a row carries for `y` (`data-copy`), else the last path segment of a detail page. */
export function copyValue(row: HTMLElement | null, pathname: string): string | null {
	const v = row?.getAttribute('data-copy');
	if (v) return v;
	const parts = pathname.split('/').filter(Boolean);
	return parts.length > 1 ? decodeURIComponent(parts[parts.length - 1]) : null;
}

/** Show only the rows whose text contains every word of `q` (case-insensitive). Returns the counts. */
export function filterRows(root: ParentNode, q: string): { shown: number; total: number } {
	const rows = Array.from(root.querySelectorAll<HTMLElement>(`${MAIN} tbody tr`));
	const words = q.toLowerCase().split(/\s+/).filter(Boolean);
	let shown = 0;
	for (const r of rows) {
		const text = (r.textContent ?? '').toLowerCase();
		r.hidden = !words.every((w) => text.includes(w));
		if (!r.hidden) shown++;
	}
	return { shown, total: rows.length };
}

export function clearFilter(root: ParentNode): void {
	for (const r of Array.from(root.querySelectorAll<HTMLElement>(`${MAIN} tbody tr`))) r.hidden = false;
}

/** The page's own server-side search field, when it has one (`/` focuses it instead of the local filter). */
export function searchInput(root: ParentNode = document): HTMLInputElement | null {
	return root.querySelector<HTMLInputElement>(`${MAIN} input[type="search"]`);
}
