// The rows and lists that name notes the server lacks, or refuses: what the
// person is being asked about (`OfflineCoordinator.lacks`), and the names left
// elsewhere of notes that are withheld now. Lazy: the mark that keeps
// a refused note's text from being read is written before this loads
// (offline.svelte.ts `withhold`).

import type { AccountRegistry } from './accounts.svelte.ts';
import { done, replicaID, req, scopeKey, unsureIn, withheldKey, type OfflineStore, type ReplicaKey, type ReplicaRecord, type RescuedText } from './offline-store.ts';
import type { FullListOpts, LackingNote, LossAccount, Tombstone, UnsureNote } from './note-loss.ts';
import type { OfflineCoordinator } from './offline.svelte.ts';
import type { NoteSummary } from './types.ts';

const listOf = (v: unknown): LackingNote[] => unsureIn({ value: v });

export async function setLacks(off: OfflineCoordinator, scope: string, vaultID: string, next: (was: LackingNote[]) => LackingNote[]): Promise<void> {
  // Refused since: its title is not shown, though its row may still be here.
  const hidden = await off.store.withheld(scope, vaultID);
  const now = listOf(await off.store.updateCache<LackingNote[]>(scope, `lacking:${vaultID}`, (was) => (was ? next(listOf(was)) : next([]).length ? next([]) : null)).catch(() => null));
  if (off.scopeForVault(vaultID) !== scope && now.length) return;
  off.lacks = [...off.lacks.filter((l) => l.scope !== scope || l.vaultID !== vaultID), ...now.map((n) => ({ ...n, scope, vaultID })).filter((l) => !hidden.has(withheldKey(l)) && !off.later.has(`${scope}|${vaultID}|${l.noteID}`))];
}

/** Notes that left the server's list, for the ones being asked about too. */
export async function onNotesDeleted(off: OfflineCoordinator, own: ReplicaKey, entries: readonly Tombstone[], after: number): Promise<void> {
  const loss = await import('./note-loss.ts');
  await loss.onNotesDeleted(off, own, entries, after);
  await loss.checkLacks(off, scopeKey(own.origin, own.userID), own.vaultID, []);
}

/** The same for a full list. Returns the notes missing from it that the
 *  server still serves. */
export async function onFullList(off: OfflineCoordinator, own: LossAccount & { key: ReplicaKey }, list: NoteSummary[], o?: FullListOpts): Promise<NoteSummary[]> {
  const loss = await import('./note-loss.ts');
  const live = await loss.onFullList(off, own, own.key, list, o);
  await loss.checkLacks(off, own.scope, own.key.vaultID, [...list, ...live]);
  return live;
}

/** `LossHost.lacking`. */
export async function lacking(off: OfflineCoordinator, scope: string, vaultID: string, notes: LackingNote[]): Promise<void> {
  await (await import('./note-loss.ts')).offerLacks(off.store, scope, vaultID, notes);
  await setLacks(off, scope, vaultID, (was) => was);
}

/** The text of a note the server lacks, to download. */
export async function lackingText(off: OfflineCoordinator, l: { vaultID: string; noteID: string; title: string }): Promise<RescuedText | null> {
  const text = await off.replicaText(l.vaultID, l.noteID);
  return text == null ? null : { vaultID: l.vaultID, noteID: l.noteID, title: l.title, text };
}

/** These notes are withheld (`unsure`: until the server's history can be
 *  read, marked here): no list, recent or index names them. */
export async function unname(off: OfflineCoordinator, accounts: AccountRegistry, scope: string, vaultID: string, noteIDs: readonly string[], unsure: readonly UnsureNote[]): Promise<void> {
  if (unsure.length) {
    // One being asked about keeps its name, its folder and its request.
    const asked = new Map((await off.storedLacks(scope, vaultID)).map((n) => [n.noteID, n]));
    await (await import('./note-loss.ts')).markUnsure(off.store, scope, vaultID, unsure.map((n) => ({ ...n, ...asked.get(n.noteID) })));
  }
  await setLacks(off, scope, vaultID, (was) => was.filter((w) => !noteIDs.includes(w.noteID)));
  await off.store.updateCache<NoteSummary[]>(scope, `notes:${vaultID}`, (was) => {
    const now = Array.isArray(was) ? was.filter((n) => !noteIDs.includes(n.id)) : was;
    return now?.length === was?.length ? was : now;
  });
  const a = accounts.list.find((x) => x.user_id && off.scopeOfAccount(x) === scope);
  if (a) await import('./home/recents.ts').then((m) => m.dropRecents(a.key, vaultID, [...noteIDs])).catch(() => {});
  await import('./projects2/index-store.ts').then((m) => m.issueIndex.dropNotes(scope, vaultID, noteIDs)).catch(() => {});
}

/** Deletes a replica that `may` lets go, in one transaction (an edit stored a
 *  moment ago is seen). True: nothing is stored any more. */
export async function deleteIf(store: OfflineStore, k: ReplicaKey, may: (r: ReplicaRecord) => boolean): Promise<boolean> {
  const db = await store.db();
  if (!db) return true;
  const tx = db.transaction('replicas', 'readwrite');
  const os = tx.objectStore('replicas');
  const rec = (await req(os.get(replicaID(k)))) as ReplicaRecord | undefined;
  const goes = !rec || may(rec);
  if (rec && goes) os.delete(replicaID(k));
  await done(tx);
  if (rec && goes) store.emit(scopeKey(k.origin, k.userID), k.vaultID);
  return goes;
}
