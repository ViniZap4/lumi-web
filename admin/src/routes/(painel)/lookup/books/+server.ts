import { json } from '@sveltejs/kit';
import { type LookupItem, unmanagedReason } from '#lib/members.ts';
import { read } from '#lib/server/api.ts';
import { searchOf } from '#lib/server/guard.ts';
import type { RequestHandler } from './$types';

/** Books by name or slug, for the panel's own pickers. Personal books take no people, so they never show. */
export const GET: RequestHandler = async (event) => {
	const q = searchOf(event.url);
	if (q === undefined) return json({ items: [] });
	const page = await read(event, (api) => api.vaults({ q, limit: 20 }));
	const items: LookupItem[] = page.items.flatMap((v) => {
		const block = unmanagedReason(v);
		return block === 'personal' ? [] : [{ id: v.id, title: v.slug, sub: v.name, block }];
	});
	return json({ items });
};
