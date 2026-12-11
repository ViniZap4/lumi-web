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
}

export function accessLevel(v: AccessInput): AccessLevel {
  if (v.mirror) return 'mirror';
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

/** A server's book group (organization model, LUMI-155/159; not served
 *  yet). Unknown kinds count as no group. */
export type BookGroupKind = 'personal' | 'group' | 'org';
export interface BookGroup {
  kind: BookGroupKind;
  name: string;
}

export function bookGroup(raw: unknown): BookGroup | null {
  if (!raw || typeof raw !== 'object') return null;
  const g = raw as { kind?: unknown; name?: unknown };
  if (g.kind !== 'personal' && g.kind !== 'group' && g.kind !== 'org') return null;
  return { kind: g.kind, name: typeof g.name === 'string' ? g.name : '' };
}
