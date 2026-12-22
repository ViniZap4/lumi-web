// The order of the list of books. The server pages them by identifier and knows no other order, so the others are made
// here, from the books read in one go.
import type { AdminVault } from './admin.ts';

export const SHELF_ORDERS = ['nome', 'mudanca', 'tamanho'] as const;
export type ShelfOrder = (typeof SHELF_ORDERS)[number];
/** Books per page of the list in the server's own order. */
export const NAME_PAGE = 50;
/** How many books an order looks at, in pages of the most the server gives, for how long, and how many the list shows. */
export const ORDER_PAGES = 5;
export const ORDER_PAGE = 200;
export const ORDER_MS = 10_000;
export const ORDER_SHOWN = 200;

export interface Shelf {
	readonly items: readonly AdminVault[];
	readonly next: string | null;
	/** The first order goes by the name shown. False when the books take more than a page: then it is the server's, by identifier. */
	readonly named: boolean;
	/** An order shows the first books only: how many it looked at, and whether there are more than that. */
	readonly cut: { readonly of: number; readonly more: boolean } | null;
	readonly failed: boolean;
	readonly q: string;
	readonly order: ShelfOrder;
	readonly query: string;
}

export const orderOf = (raw: string | null): ShelfOrder => SHELF_ORDERS.find((o) => o === raw) ?? 'nome';

/** By the name shown, newest first or largest first; equal ones stay in the server's order, and a book that never changed goes last. */
export function inOrder(books: readonly AdminVault[], order: ShelfOrder, locale = 'pt-BR'): AdminVault[] {
	if (order === 'nome') {
		const by = new Intl.Collator(locale, { numeric: true });
		return [...books].sort((a, b) => by.compare(a.name || a.slug, b.name || b.slug));
	}
	const at = (v: AdminVault) => (order === 'tamanho' ? v.crdtBytes : v.lastChangeAt ? Date.parse(v.lastChangeAt) : -Infinity);
	return [...books].sort((a, b) => (at(a) === at(b) ? 0 : at(b) > at(a) ? 1 : -1));
}
