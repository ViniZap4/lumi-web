// Suggestion sources of typed properties (SPEC-PROPRIEDADES §3) that need
// the network: the book's `properties:` schema (book settings) and the
// book's members. One request per book until it is forgotten (the book's
// settings changed, access revoked, sign-out); a failed read is never
// cached and reads empty.

import { books } from '../books.svelte.ts';
import { getBookSettings } from '../dates/settings-api.ts';
import * as api from '../api.ts';

type Members = { username: string; name: string }[];

const schemas = new Map<string, Promise<Record<string, unknown>>>();
const members = new Map<string, Promise<Members>>();

/** A per-book cached read: one request while it runs, kept once it
 *  succeeds; a failure leaves the cache (the next call asks again) and
 *  reads as `fallback`. */
export function cachedRead<T>(cache: Map<string, Promise<T>>, vaultID: string, load: () => Promise<T>, fallback: T): Promise<T> {
  let p = cache.get(vaultID);
  if (!p) {
    const mine: Promise<T> = load().catch(() => {
      if (cache.get(vaultID) === mine) cache.delete(vaultID);
      return fallback;
    });
    cache.set(vaultID, mine);
    p = mine;
  }
  return p;
}

/** The book settings' `properties:` (an empty object when absent or unreadable). */
export function propSchema(vaultID: string): Promise<Record<string, unknown>> {
  return cachedRead(
    schemas,
    vaultID,
    async () => {
      const client = books.clientForVault(vaultID);
      if (!client) throw new Error('no client');
      const x = ((await getBookSettings(client, vaultID)) as { properties?: unknown }).properties;
      return x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
    },
    {},
  );
}

/** The book's members (username, display name). */
export function bookMembers(vaultID: string): Promise<Members> {
  return cachedRead(
    members,
    vaultID,
    async () => (await api.listVaultMembers(vaultID)).map((m) => ({ username: m.username, name: (m as { display_name?: string }).display_name || m.username })),
    [],
  );
}

/** Forget cached sources: one book's (its settings changed, access
 *  revoked) or, with no id, every book's (sign-out, session ended). */
export function forgetPropSources(vaultID?: string): void {
  if (vaultID == null) {
    schemas.clear();
    members.clear();
    return;
  }
  schemas.delete(vaultID);
  members.delete(vaultID);
}
