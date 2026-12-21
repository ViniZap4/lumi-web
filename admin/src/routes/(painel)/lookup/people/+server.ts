import { json } from '@sveltejs/kit';
import type { LookupItem } from '#lib/members.ts';
import { read } from '#lib/server/api.ts';
import { searchOf } from '#lib/server/guard.ts';
import type { RequestHandler } from './$types';

/** Accounts by name or username, for the panel's own pickers. The browser never talks to the admin API. */
export const GET: RequestHandler = async (event) => {
	const q = searchOf(event.url);
	if (q === undefined) return json({ items: [] });
	const page = await read(event, (api) => api.users({ q, limit: 20 }));
	const items: LookupItem[] = page.items.map((u) => ({
		id: u.id,
		title: u.username,
		sub: u.displayName,
		block: u.state === 'disabled' ? 'disabled' : null
	}));
	return json({ items });
};
