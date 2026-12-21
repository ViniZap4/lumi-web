// Who reaches a book, and which member writes the server would accept (SPEC-ADMIN §2.11). Pure: the pages only draw
// what comes out of here, and never offer an action the contract refuses. The server stays the authority.
import type { AdminVault, ReachLevel, UnmanagedReason, UserBook, VaultMember, VaultRole } from './admin.ts';
import type { MatrixRow } from './enterprise.ts';
import { isMirror } from './folders.ts';

/** Why this book takes no member writes; null when it does. */
export function unmanagedReason(vault: Pick<AdminVault, 'kind' | 'federation'>): UnmanagedReason | null {
	if (vault.kind === 'personal') return 'personal';
	if (isMirror(vault)) return 'mirror';
	return vault.federation?.role === 'follower' ? 'federated' : null;
}

/** A server with the member writes sends `level` on every role; an older one shows read-only lists. */
export function hasMemberWrites(roles: readonly VaultRole[]): boolean {
	return roles.length > 0 && roles.every((r) => r.level !== null);
}

/** A source of access that is not the direct role: a group (slug) or the whole organization. */
export type Via = { readonly kind: 'group'; readonly slug: string } | { readonly kind: 'org' };

/** `group:eng`, `group-owner:eng` and `org`; `owner` and `direct` are not indirect. */
export function indirectVia(via: readonly string[]): Via[] {
	const out: Via[] = [];
	for (const v of via) {
		if (v === 'org') out.push({ kind: 'org' });
		const m = /^group(?:-owner)?:(.+)$/.exec(v);
		if (m && !out.some((x) => x.kind === 'group' && x.slug === m[1])) out.push({ kind: 'group', slug: m[1] });
	}
	return out;
}

export interface PersonRow {
	readonly id: string;
	readonly username: string | null;
	readonly displayName: string;
	readonly owner: boolean;
	readonly direct: { readonly id: string; readonly name: string } | null;
	readonly joinedAt: string | null;
	/** null when the matrix could not be read. */
	readonly level: ReachLevel | null;
	readonly via: readonly Via[];
}

/** Direct members first (the server's order), then who only comes in through a group or the organization. */
export function peopleOf(
	members: readonly VaultMember[],
	matrix: readonly MatrixRow[] | null,
	names: ReadonlyMap<string, string>
): PersonRow[] {
	const rows = new Map((matrix ?? []).map((r) => [r.user, r]));
	const direct = members.map((m): PersonRow => {
		const r = rows.get(m.user.id);
		rows.delete(m.user.id);
		return {
			id: m.user.id,
			username: m.user.username,
			displayName: m.displayName,
			owner: m.owner,
			direct: m.role,
			joinedAt: m.joinedAt,
			level: matrix === null ? null : (r?.level ?? 'none'),
			via: indirectVia(r?.via ?? [])
		};
	});
	const indirect = [...rows.values()].map((r): PersonRow => ({
		id: r.user,
		username: names.get(r.user) ?? null,
		displayName: '',
		owner: r.via.includes('owner'),
		direct: null,
		joinedAt: null,
		level: r.level,
		via: indirectVia(r.via)
	}));
	indirect.sort((a, b) => (a.username ?? a.id).localeCompare(b.username ?? b.id));
	return [...direct, ...indirect];
}

/** The seed Admin role with a single holder: that person can be neither removed nor demoted (rule 4). */
export function isSoleAdmin(roleId: string | undefined, roles: readonly VaultRole[]): boolean {
	const r = roles.find((x) => x.id === roleId);
	return r !== undefined && r.seed && r.name === 'Admin' && r.members <= 1;
}

const RANK: Record<ReachLevel, number> = { none: 0, read: 1, comment: 2, edit: 3, admin: 4 };

/**
 * The roles worth offering. A disabled account may only be narrowed (rule 8): the panel cannot compare capabilities,
 * so it offers roles of a strictly lower level that manage nothing; without a direct role there is none.
 */
export function roleChoices(roles: readonly VaultRole[], currentId: string | null, disabled: boolean): VaultRole[] {
	if (!disabled) return [...roles];
	const now = roles.find((r) => r.id === currentId);
	if (!now) return [];
	return roles.filter((r) => r.id === now.id || (!r.sensitive && RANK[r.level ?? 'admin'] < RANK[now.level ?? 'none']));
}

export interface Subject {
	readonly self: boolean;
	readonly owner: boolean;
	readonly disabled: boolean;
	readonly soleAdmin: boolean;
	readonly hasDirect: boolean;
}
export interface Can {
	readonly set: boolean;
	readonly remove: boolean;
}

/** What the contract allows on one person in one book; `writable` is false for a token session or an unmanaged book. */
export function allowed(s: Subject, book: { readonly writable: boolean; readonly archived: boolean }): Can {
	if (!book.writable || s.owner) return { set: false, remove: false };
	return {
		set: !s.self && !book.archived && !(s.hasDirect && s.soleAdmin) && !(s.disabled && !s.hasDirect),
		remove: s.hasDirect && !s.soleAdmin
	};
}

/** The groups and the organization that still give access once the direct role is gone, by name. */
export function remainingVia(book: Pick<UserBook, 'groups' | 'org'>, org: string): string[] {
	return [...new Set([...book.groups.map((g) => g.group.name), ...(book.org ? [org] : [])])];
}

/** One result of the panel's own lookups (`/lookup/...`), with why the contract would refuse it. */
export interface LookupItem {
	readonly id: string;
	readonly title: string;
	readonly sub: string;
	readonly block: 'disabled' | 'mirror' | 'federated' | null;
}

/** What the page offers beyond the rows: whom "Dar acesso" can take, and whether one may join. */
export interface BookOffers {
	readonly person: boolean;
	readonly grant: boolean;
	readonly join: boolean;
}
export function bookOffers(b: {
	readonly vault: Pick<AdminVault, 'kind' | 'federation'>;
	readonly members: readonly VaultMember[];
	readonly roles: readonly VaultRole[];
	readonly matrix: readonly MatrixRow[] | null;
	readonly self: string | null;
}): BookOffers {
	const archived = (b.matrix ?? []).some((r) => r.ceilings.includes('archived'));
	const open = b.self !== null && !archived && unmanagedReason(b.vault) === null;
	const grant = open && (b.vault.kind === 'group' || b.vault.kind === 'org');
	return {
		person: open && hasMemberWrites(b.roles),
		grant,
		join: grant && !b.members.some((m) => m.user.id === b.self)
	};
}

/** Whether the session may give a person access to one more book: not itself, and not a disabled account. */
export function mayGive(self: string | null, user: { readonly id: string; readonly state: string }): boolean {
	return self !== null && self !== user.id && user.state !== 'disabled';
}
