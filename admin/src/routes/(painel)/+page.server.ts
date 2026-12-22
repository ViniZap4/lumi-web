import type { AdminClient, AuditEntry } from '#lib/admin.ts';
import { accessChanges, partiesOf } from '#lib/audit.ts';
import { read, readOptional } from '#lib/server/api.ts';
import type { PageServerLoad } from './$types';

const SHOWN = 6;
const PAGE = 100;
const PAGES = 3;

/** The newest access changes. A busy server buries them under notes and sign-ins, so it looks back a few pages. */
async function recentChanges(api: AdminClient): Promise<{ rows: AuditEntry[]; scanned: number; all: boolean }> {
	const rows: AuditEntry[] = [];
	let scanned = 0;
	let before: number | undefined;
	for (let n = 0; n < PAGES; n++) {
		const page = await api.audit({ limit: PAGE, before });
		rows.push(...accessChanges(page.entries));
		scanned += page.entries.length;
		if (!page.more || page.entries.length === 0) return { rows: rows.slice(0, SHOWN), scanned, all: true };
		if (rows.length >= SHOWN) break;
		before = page.entries[page.entries.length - 1].id;
	}
	return { rows: rows.slice(0, SHOWN), scanned, all: false };
}

export const load: PageServerLoad = async (event) => {
	event.depends('admin:overview');
	const [status, audit, locked, users, vaults, tokens] = await Promise.all([
		read(event, (api) => api.status()),
		readOptional(event, recentChanges),
		readOptional(event, (api) => api.users({ state: 'locked', limit: 10 })),
		// Names for the audit rows, which carry ids only.
		readOptional(event, (api) => api.users({ limit: 200 })),
		readOptional(event, (api) => api.vaults({ limit: 200 })),
		readOptional(event, (api) => api.tokens({ limit: 200 }))
	]);
	const sessions = new Map((tokens?.items ?? []).flatMap((t): [string, string][] => (t.user ? [[t.id, t.user.id]] : [])));
	const names = new Map((tokens?.items ?? []).flatMap((t): [string, string][] => (t.user ? [] : [[t.id, t.name]])));
	const changes = (audit?.rows ?? []).map((e) => {
		const { subject, actor, token } = partiesOf(e);
		const by = actor ?? (token === null ? null : (sessions.get(token) ?? null));
		return { ...e, subject, by: by === subject ? null : by, credential: (token && names.get(token)) || null };
	});
	const people = new Set(changes.flatMap((e) => [e.subject, e.by]));
	const books = new Set(changes.map((e) => e.vaultId));
	return {
		status,
		changes: audit && changes,
		/** How many audit rows were read, when there are older ones. */
		scanned: audit && !audit.all ? audit.scanned : null,
		people: (users?.items ?? []).filter((u) => people.has(u.id)).map((u): [string, string] => [u.id, u.displayName || u.username]),
		books: (vaults?.items ?? []).filter((v) => books.has(v.id)).map((v): [string, string] => [v.id, v.name || v.slug]),
		locked: locked?.items.map((u) => ({ id: u.id, name: u.displayName ? `${u.displayName} (@${u.username})` : `@${u.username}`, failedLogins: u.failedLogins })) ?? [],
		fetchedAt: Date.now()
	};
};
