import { type AdminClient, isUUID } from '../admin.ts';
import type { MatrixRow } from '../enterprise.ts';

export type MatrixFilter = { user: string } | { group: string } | { vault: string };

/** ?usuario= | ?grupo= | ?cofre= (exactly one, a UUID), as the API's matrix filter; null when none or malformed. */
export function matrixFilterOf(url: URL): MatrixFilter | null {
	const pick = (k: string) => {
		const v = url.searchParams.get(k)?.toLowerCase() ?? '';
		return isUUID(v) ? v : null;
	};
	const user = pick('usuario');
	const group = pick('grupo');
	const vault = pick('cofre');
	const n = [user, group, vault].filter(Boolean).length;
	if (n !== 1) return null;
	if (user) return { user };
	if (group) return { group };
	return { vault: vault! };
}

export interface Labels {
	readonly users: { id: string; username: string; name: string }[];
	readonly groups: { id: string; slug: string; name: string }[];
	readonly vaults: { id: string; slug: string; name: string; kind: string | null }[];
}

/**
 * Names for the pickers and the rows: the first page of users and books (200, the API's cap) and every group. Ids
 * past that still show, as short ids.
 */
export async function loadLabels(api: AdminClient): Promise<Labels> {
	const [users, groups, vaults] = await Promise.all([
		api.users({ limit: 200 }),
		api.groups().catch(() => []),
		api.vaults({ limit: 200 })
	]);
	return {
		users: users.items.map((u) => ({ id: u.id, username: u.username, name: u.displayName })),
		groups: groups.map((g) => ({ id: g.id, slug: g.slug, name: g.name })),
		vaults: vaults.items.map((v) => ({ id: v.id, slug: v.slug, name: v.name, kind: v.kind }))
	};
}

/** Rows sorted for reading: by book, then person. */
export function sortRows(rows: MatrixRow[], labels: Labels): MatrixRow[] {
	const u = new Map(labels.users.map((x) => [x.id, x.username]));
	const v = new Map(labels.vaults.map((x) => [x.id, x.slug]));
	return [...rows].sort(
		(a, b) =>
			(v.get(a.vault) ?? a.vault).localeCompare(v.get(b.vault) ?? b.vault) ||
			(u.get(a.user) ?? a.user).localeCompare(u.get(b.user) ?? b.user)
	);
}
