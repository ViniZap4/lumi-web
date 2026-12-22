import type { UserState } from '#lib/admin.ts';
import { listAddress, listQuery } from '#lib/panes.ts';
import { read, readOptional } from '#lib/server/api.ts';
import { cursorOf, searchOf } from '#lib/server/guard.ts';
import type { LayoutServerLoad } from './$types';

const STATES: readonly string[] = ['active', 'locked', 'disabled'] satisfies UserState[];

/**
 * The list stays beside the person it opened, so it loads here. It reads the route and its own words of the address, and
 * not which person: going from one to the next asks for that person alone.
 */
export const load: LayoutServerLoad = async (event) => {
	const alone = event.route.id === '/(painel)/usuarios';
	const at = listAddress(event.url, alone);
	const q = searchOf(at);
	const raw = at.searchParams.get('estado') ?? '';
	const state = STATES.includes(raw) ? (raw as UserState) : undefined;
	const after = cursorOf(at);
	// Beside an open page a list that fails says so in its own pane.
	const got = await (alone ? read : readOptional)(event, (api) => api.users({ q, state, after, limit: 50 }));
	return {
		people: { items: got?.items ?? [], next: got?.next ?? null, failed: got === null, q: q ?? '', state: state ?? null, query: listQuery({ busca: q, estado: state, apos: after }) }
	};
};
