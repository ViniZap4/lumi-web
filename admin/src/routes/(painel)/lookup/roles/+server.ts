import { error, json } from '@sveltejs/kit';
import { isUUID } from '#lib/admin.ts';
import { read } from '#lib/server/api.ts';
import type { RequestHandler } from './$types';

/** The roles of one book, for the role dialog on a person's page. */
export const GET: RequestHandler = async (event) => {
	const id = event.url.searchParams.get('vault') ?? '';
	if (!isUUID(id)) error(400, event.locals.t.members.invalid);
	const { roles } = await read(event, (api) => api.vaultMembers(id));
	return json({ roles });
};
