import { listAddress, listQuery } from '#lib/panes.ts';
import { read } from '#lib/server/api.ts';
import { cursorOf, searchOf } from '#lib/server/guard.ts';
import type { LayoutServerLoad } from './$types';

/** The list stays beside the book it opened (see the one of people). */
export const load: LayoutServerLoad = async (event) => {
	const at = listAddress(event.url, event.route.id === '/(painel)/cofres');
	const q = searchOf(at);
	const after = cursorOf(at);
	const { items, next } = await read(event, (api) => api.vaults({ q, after, limit: 50 }));
	return { shelf: { items, next, q: q ?? '', query: listQuery({ busca: q, apos: after }) } };
};
