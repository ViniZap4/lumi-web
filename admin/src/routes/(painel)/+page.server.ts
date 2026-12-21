import { accessChanges } from '#lib/audit.ts';
import { read, readOptional } from '#lib/server/api.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	event.depends('admin:overview');
	const [status, audit, locked, users, vaults] = await Promise.all([
		read(event, (api) => api.status()),
		readOptional(event, (api) => api.audit({ limit: 100 })),
		readOptional(event, (api) => api.users({ state: 'locked', limit: 10 })),
		// Names for the audit rows, which carry ids only.
		readOptional(event, (api) => api.users({ limit: 200 })),
		readOptional(event, (api) => api.vaults({ limit: 200 }))
	]);
	const changes = audit ? accessChanges(audit.entries).slice(0, 6) : null;
	const people = new Set((changes ?? []).map((e) => e.userId));
	const books = new Set((changes ?? []).map((e) => e.vaultId));
	return {
		status,
		changes,
		people: (users?.items ?? []).filter((u) => people.has(u.id)).map((u): [string, string] => [u.id, u.displayName || u.username]),
		books: (vaults?.items ?? []).filter((v) => books.has(v.id)).map((v): [string, string] => [v.id, v.name || v.slug]),
		locked: locked?.items.map((u) => ({ id: u.id, name: u.displayName || u.username, failedLogins: u.failedLogins })) ?? [],
		fetchedAt: Date.now()
	};
};
