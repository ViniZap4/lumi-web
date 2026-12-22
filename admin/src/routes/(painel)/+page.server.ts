import { isUUID } from '#lib/admin.ts';
import { act, field, invalid, read, readOptional } from '#lib/server/api.ts';
import { nameRows, scanAccess } from '#lib/server/audit.ts';
import type { Actions, PageServerLoad } from './$types';

const SHOWN = 6;
const PAGES = 3;

export const load: PageServerLoad = async (event) => {
	event.depends('admin:overview');
	const [status, audit, locked, org] = await Promise.all([
		read(event, (api) => api.status()),
		readOptional(event, async (api) => {
			const page = await scanAccess(api, {}, SHOWN, PAGES);
			return { ...(await nameRows(api, page.entries)), scanned: page.scanned, all: !page.more };
		}),
		readOptional(event, (api) => api.users({ state: 'locked', limit: 10 })),
		readOptional(event, (api) => api.org())
	]);
	return {
		status,
		/** The server's own name for itself, when it has an organization. */
		name: org?.name ?? null,
		changes: audit && audit.rows,
		names: audit?.names ?? { people: {}, books: {}, groups: {} },
		/** How many audit rows were read, when there are older ones. */
		scanned: audit && !audit.all ? audit.scanned : null,
		locked: locked?.items.map((u) => ({ id: u.id, name: u.displayName ? `${u.displayName} (@${u.username})` : `@${u.username}`, failedLogins: u.failedLogins })) ?? [],
		fetchedAt: Date.now()
	};
};

export const actions: Actions = {
	/** The locked account of an attention row, without leaving the overview. */
	unlock: async (event) => {
		const id = field(await event.request.formData(), 'user').toLowerCase();
		const t = event.locals.t.users.detail;
		if (!isUUID(id)) return invalid(t.notFound);
		return act(event, t.unlockedMessage, (api) => api.unlockUser(id));
	}
};
