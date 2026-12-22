import type { AdminClient, AdminVault } from '#lib/admin.ts';
import { listAddress, listQuery } from '#lib/panes.ts';
import { read, readOptional } from '#lib/server/api.ts';
import { cursorOf, searchOf } from '#lib/server/guard.ts';
import { NAME_PAGE, ORDER_MS, ORDER_PAGE, ORDER_PAGES, ORDER_SHOWN, type Shelf, inOrder, orderOf } from '#lib/shelf.ts';
import type { LayoutServerLoad } from './$types';

interface Found {
	readonly items: readonly AdminVault[];
	readonly next: string | null;
}
/** Stops between pages once `stop` says so; what was read until then is still a list, with more after it. */
async function gather(api: AdminClient, q: string | undefined, stop: AbortSignal): Promise<Found> {
	const items: AdminVault[] = [];
	let after: string | undefined;
	for (let n = 0; n < ORDER_PAGES && (n === 0 || !stop.aborted); n++) {
		let got: Found;
		try {
			got = await api.vaults({ q, after, limit: ORDER_PAGE });
		} catch (e) {
			if (n > 0 && stop.aborted) break;
			throw e;
		}
		items.push(...got.items);
		if (!got.next) return { items, next: null };
		after = got.next;
	}
	return { items, next: after ?? null };
}

/** The list stays beside the book it opened (see the one of people). */
export const load: LayoutServerLoad = async (event) => {
	const alone = event.route.id === '/(painel)/cofres';
	const at = listAddress(event.url, alone);
	const q = searchOf(at);
	const order = orderOf(at.searchParams.get('ordem'));
	const byName = order === 'nome';
	const after = byName ? cursorOf(at) : undefined;
	const { locale } = event.locals;
	/** What the list shows, for the open book to carry. */
	const query = listQuery({ busca: q, ordem: byName ? undefined : order, apos: after });
	// Nobody reads on for a browser that left, and one limit holds for all the pages of an order.
	const gone = event.request.signal;
	const stop = byName ? gone : AbortSignal.any([gone, AbortSignal.timeout(ORDER_MS)]);
	const ask = (api: AdminClient): Promise<Found> => (byName ? api.vaults({ q, after, limit: NAME_PAGE }) : gather(api, q, stop));
	const shelfOf = (got: Found | null): Shelf => {
		const all = got?.items ?? [];
		const named = !after && !got?.next && all.length <= NAME_PAGE;
		return {
			items: byName && !named ? all : inOrder(all, order, locale).slice(0, ORDER_SHOWN),
			next: byName ? (got?.next ?? null) : null,
			named,
			cut: !byName && (all.length > ORDER_SHOWN || !!got?.next) ? { of: all.length, more: !!got?.next } : null,
			failed: got === null,
			q: q ?? '',
			order,
			query
		};
	};
	if (alone) return { shelf: shelfOf(await read(event, ask, stop)), shelfQuery: query };
	// The open book never waits for its list: that comes when it is ready, and one that fails says so in its own pane.
	// The answer is on its way by then, so a dead token is a failed list here and a new login for the book's own load.
	const later = readOptional(event, ask, stop).then(shelfOf, () => shelfOf(null));
	return { shelf: later as Shelf | Promise<Shelf>, shelfQuery: query };
};
