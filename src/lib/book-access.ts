// A server book's access level for the signed-in account (SPEC-PARTE2
// §2.2, LUMI-165): one word derived from GET /api/vaults (`role`,
// `can_edit`, the mirror flag) and the feed's `vault.access`, first
// match wins. Local books are full access and show nothing. Pure.

export type AccessLevel = 'mirror' | 'comments' | 'read' | 'admin' | 'edit';

export interface AccessInput {
  mirror?: boolean;
  can_edit?: boolean | null;
  role?: string | null;
  /** The account owns the book (an Admin-equivalent grant). */
  owner?: boolean;
  /** SPEC-ENTERPRISE §6.6 `access.level`, when the server sends it. */
  level?: string | null;
}

export function accessLevel(v: AccessInput): AccessLevel {
  if (v.mirror) return 'mirror';
  // The server's effective level wins (grants, ceilings): it is the
  // union of every source, which role/can_edit alone cannot tell.
  if (v.level === 'admin' || v.level === 'edit' || v.level === 'read') return v.level;
  if (v.level === 'comment') return 'comments';
  if (v.can_edit === false) return v.role === 'Commenter' ? 'comments' : 'read';
  if (v.role === 'Admin' || v.owner) return 'admin';
  return 'edit';
}

/** The read-only seal shows (Início row, chip, cross-book pane, crumb). */
export function sealed(l: AccessLevel | null | undefined): boolean {
  return l === 'mirror' || l === 'comments' || l === 'read';
}

/** The level word shown on the Início row (`read` shows the seal only,
 *  `admin` nothing). */
export function rowWord(l: AccessLevel | null | undefined): AccessLevel | null {
  return l === 'mirror' || l === 'comments' || l === 'edit' ? l : null;
}

/** A server's book group (SPEC-ENTERPRISE §5: `kind` plus the owning
 *  `group` object). `standard` and unknown kinds count as no group. */
export type BookGroupKind = 'personal' | 'group' | 'org';
export interface BookGroup {
  kind: BookGroupKind;
  name: string;
}

export function bookGroup(raw: unknown, kind?: unknown): BookGroup | null {
  const g = raw && typeof raw === 'object' ? (raw as { kind?: unknown; name?: unknown; slug?: unknown }) : null;
  const k = kind ?? g?.kind;
  if (k !== 'personal' && k !== 'group' && k !== 'org') return null;
  const name = typeof g?.name === 'string' && g.name ? g.name : typeof g?.slug === 'string' ? g.slug : '';
  // A group book whose group the caller may not name (a guest, §6.1)
  // falls under no header rather than an empty one.
  if (k === 'group' && !name) return null;
  return { kind: k, name };
}

export interface ViaLabels {
  owner: string;
  direct: string;
  org: string;
  /** "via grupo {group}" */
  group: string;
  /** "dono do grupo {group}" */
  groupOwner: string;
}

/** Human words for `via`, joined by " · ". Empty for no access payload. */
export function viaText(via: readonly string[] | null | undefined, l: ViaLabels): string {
  const out: string[] = [];
  for (const v of via ?? []) {
    const m = /^(group|group-owner):(.+)$/.exec(v);
    if (m) out.push((m[1] === 'group' ? l.group : l.groupOwner).replace('{group}', m[2]));
    else if (v === 'owner' || v === 'direct' || v === 'org') out.push(l[v]);
  }
  return out.join(' · ');
}

/** The book-wide read-only flag clamps this account (§6.4). */
export function readOnlyBook(ceilings: readonly string[] | null | undefined): boolean {
  return !!ceilings?.includes('read_only_book');
}
