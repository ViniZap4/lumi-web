// The rows of offline-store.ts that only a full list or a folder rule changes
// (note-loss.ts, and lazy with it): `lacking`, `unsure`, `withheld` and
// `rules`, always together in one transaction, since other tabs write them.
// What keeps a withheld text from being read stays in the store itself.

import { cacheID, debtIn, unsureIn, withheldIn, WITHHELD, type OfflineStore, type RulesDebt } from './offline-store.ts';
import type { LackingNote, UnsureNote } from './note-loss.ts';

function rows(os: IDBObjectStore, scope: string, vaultID: string) {
  const id = (name: string): string => cacheID(scope, name + vaultID);
  return {
    read(name: string, then: (row: unknown) => void): void {
      const get = os.get(id(name));
      get.onsuccess = () => then(get.result);
    },
    put: (name: string, value: unknown): void => void os.put({ id: id(name), scope, at: Date.now(), value }),
    drop: (name: string): void => void os.delete(id(name)),
  };
}

/** The history was read and hides nothing: `noteID` may be read again.
 *  null when it was withheld for a reason meanwhile. */
export async function releaseUnsure(store: OfflineStore, scope: string, vaultID: string, noteID: string): Promise<UnsureNote | null> {
  let out: UnsureNote | null = null;
  await store.editCache(scope, (os) => {
    const r = rows(os, scope, vaultID);
    store.editUnsure(os, scope, vaultID, (was) => {
      out = was.find((n) => n.noteID === noteID) ?? null;
      return was.filter((n) => n.noteID !== noteID);
    });
    r.read(WITHHELD, (row) => {
      if (!out) return;
      const now = withheldIn(row).filter((n) => n !== noteID);
      if (now.length) r.put(WITHHELD, now);
      else r.drop(WITHHELD);
    });
  });
  if (out) store.emit(scope, vaultID);
  return out;
}

/** The folder rules changed (SPEC-ENTERPRISE §8.8). In one step, what was
 *  unsure and what the person was being asked about is withheld for good, and
 *  `owe`: the next list is owed to the rule, also after a reload. Returns the
 *  notes it took from the person. */
export async function settleRules(store: OfflineStore, scope: string, vaultID: string, owe = true): Promise<string[]> {
  let asked: string[] = [];
  await store.editCache(scope, (os) => {
    const r = rows(os, scope, vaultID);
    r.read('lacking:', (row) => (asked = unsureIn(row).map((n) => n.noteID)));
    r.read('rules:', (row) => {
      const was = debtIn(row);
      if (owe || was) r.put('rules:', { at: owe ? Date.now() : was!.at, asked: [...new Set([...(was?.asked ?? []), ...asked])] } satisfies RulesDebt);
    });
    r.read(WITHHELD, (row) => {
      const now = new Set([...withheldIn(row), ...asked]);
      if (now.size) r.put(WITHHELD, [...now]);
    });
    r.drop('lacking:');
    r.drop('unsure:');
  });
  store.emit(scope, vaultID);
  return asked;
}

/** The rule change no list has answered yet: when, and which notes the person
 *  was being asked about. */
export async function rulesOwed(store: OfflineStore, scope: string, vaultID: string): Promise<RulesDebt | null> {
  return (await store.getCache<RulesDebt>(scope, `rules:${vaultID}`))?.value ?? null;
}

/** A list asked for at `since` was judged under it. */
export async function payRules(store: OfflineStore, scope: string, vaultID: string, since: number): Promise<void> {
  await store.updateCache<RulesDebt>(scope, `rules:${vaultID}`, (was) => (was && was.at < since ? null : was));
}

/** The person is asked about these; not about one withheld meanwhile, and
 *  about none while a rule change is owed a list: those are withheld. */
export async function offerLacks(store: OfflineStore, scope: string, vaultID: string, notes: readonly LackingNote[]): Promise<void> {
  await store.editCache(scope, (os) => {
    const r = rows(os, scope, vaultID);
    let owed = false;
    let kept: string[] = [];
    r.read('rules:', (row) => (owed = !!debtIn(row)));
    r.read(WITHHELD, (row) => (kept = withheldIn(row)));
    r.read('lacking:', (row) => {
      const now = notes.filter((n) => !kept.includes(n.noteID));
      if (!now.length) return;
      const ids = now.map((n) => n.noteID);
      if (owed) r.put(WITHHELD, [...kept, ...ids]);
      else r.put('lacking:', [...unsureIn(row).filter((n) => !ids.includes(n.noteID)), ...now]);
    });
  });
  store.emit(scope, vaultID);
}
