// Suggestion sources of typed properties (SPEC-PROPRIEDADES §3) that need
// the network: the book's `properties:` schema (book settings) and the
// book's members. One request per book per session; offline reads empty.

import { books } from '../books.svelte.ts';
import { getBookSettings } from '../dates/settings-api.ts';
import * as api from '../api.ts';

const schemas = new Map<string, Promise<Record<string, unknown>>>();
const members = new Map<string, Promise<{ username: string; name: string }[]>>();

/** The book settings' `properties:` (an empty object when absent or unreadable). */
export function propSchema(vaultID: string): Promise<Record<string, unknown>> {
  let p = schemas.get(vaultID);
  if (!p) {
    const client = books.clientForVault(vaultID);
    p = client
      ? getBookSettings(client, vaultID).then(
          (s) => {
            const x = (s as { properties?: unknown }).properties;
            return x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
          },
          () => ({}),
        )
      : Promise.resolve({});
    schemas.set(vaultID, p);
  }
  return p;
}

/** The book's members (username, display name). */
export function bookMembers(vaultID: string): Promise<{ username: string; name: string }[]> {
  let p = members.get(vaultID);
  if (!p) {
    p = api.listVaultMembers(vaultID).then(
      (l) => l.map((m) => ({ username: m.username, name: (m as { display_name?: string }).display_name || m.username })),
      () => [],
    );
    members.set(vaultID, p);
    // A failure is not cached: the next editor asks again.
    void p.then((l) => {
      if (!l.length) members.delete(vaultID);
    });
  }
  return p;
}

/** Forget a book's cached sources (settings changed, sign-out). */
export function forgetPropSources(vaultID: string): void {
  schemas.delete(vaultID);
  members.delete(vaultID);
}
