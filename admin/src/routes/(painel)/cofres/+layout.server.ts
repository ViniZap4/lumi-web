import { listAddress, listQuery } from '#lib/panes.ts';
import { read, readOptional } from '#lib/server/api.ts';
import { cursorOf, searchOf } from '#lib/server/guard.ts';
import type { LayoutServerLoad } from './$types';

/** The list stays beside the book it opened (see the one of people). */
export const load: LayoutServerLoad = async (event) => {
	const alone = event.route.id === '/(painel)/cofres';
	const at = listAddress(event.url, alone);
	const q = searchOf(at);
	const after = cursorOf(at);
	// Beside an open page a list that fails says so in its own pane.
	const got = await (alone ? read : readOptional)(event, (api) => api.vaults({ q, after, limit: 50 }));
	return { shelf: { items: got?.items ?? [], next: got?.next ?? null, failed: got === null, q: q ?? '', query: listQuery({ busca: q, apos: after }) } };
};
