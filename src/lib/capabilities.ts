// Capability catalogue and wildcard-aware matcher.
//
// Mirrors `server/internal/domain/capability.go`. Keep this file in
// sync — the server's CapabilitySet uses three forms:
//   - exact strings (e.g. "note.edit")
//   - prefix wildcards (e.g. "note.*", "members.*")
//   - the catch-all "*"
//
// hasCapability() matches the server's Has() semantics exactly so a
// client-side pre-gate can never disagree with the server's enforcement.

import tm from './i18n/catalog/members.ts';

export interface CapabilityDef {
  /** Wire identifier — must match the server's domain.Capability constants. */
  id: string;
  /** Human-friendly label used in role-editor checkboxes (localized). */
  label: string;
  /** Coarse grouping for the role editor (localized: Notes / Members / Roles / Book / Audit). */
  group: string;
}

/**
 * Catalogue of concrete capabilities a custom role can grant. Aggregate
 * wildcards (`*`, `note.*`, `members.*`, `roles.*`, `vault.*`) are
 * intentionally omitted — they're for seed roles only. A custom role
 * that needs broad access should explicitly select every concrete
 * capability instead.
 */
const cap = (id: keyof typeof tm.caps, group: keyof typeof tm.capGroups): CapabilityDef => ({
  id,
  get label() { return tm.caps[id]; },
  get group() { return tm.capGroups[group]; },
});
export const CAPABILITY_CATALOGUE: CapabilityDef[] = [
  cap('note.read', 'Notes'),
  cap('note.create', 'Notes'),
  cap('note.edit', 'Notes'),
  cap('note.delete', 'Notes'),
  cap('note.move', 'Notes'),
  cap('members.invite', 'Members'),
  cap('members.manage', 'Members'),
  cap('roles.manage', 'Roles'),
  cap('vault.manage', 'Vault'),
  cap('vault.export', 'Vault'),
  cap('vault.federate', 'Vault'),
  cap('webhook.manage', 'Vault'),
  cap('audit.read', 'Audit'),
];

/**
 * Reports whether `set` grants `needed`. Mirrors the server's
 * CapabilitySet.Has() exactly:
 *   - "*" matches any capability
 *   - "note.*" matches "note.read" / "note.edit" etc., NOT "note" alone
 *   - exact strings match themselves only
 *
 * `needed` must NOT contain wildcards.
 */
export function hasCapability(set: readonly string[], needed: string): boolean {
  for (const granted of set) {
    if (granted === '*' || granted === needed) return true;
    if (granted.endsWith('.*')) {
      const prefix = granted.slice(0, -1); // "note.*" → "note."
      if (needed.startsWith(prefix) && needed.length > prefix.length) {
        return true;
      }
    }
  }
  return false;
}
