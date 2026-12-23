// App-level offline coordinator (web). No Yjs here — this module is
// part of the eager bundle; everything CRDT lives in the lazy editor
// chunk (lib/replica.ts, lib/editor-session.svelte.ts).
//
// Responsibilities:
//   - map books/accounts to replica scopes (server origin + user id);
//   - reactive "pending" bookkeeping per book (dirty replicas);
//   - conflict copies of the open note;
//   - LGPD wipes: sign-out, session.ended, vault.revoked, boot sweep —
//     each returns the unsent text so the UI can offer an export
//     before (sign-out) or right after (server-initiated) the wipe;
//   - note tombstones: a deleted note's replica becomes a conflict copy
//     when it had unsent edits, and is dropped either way, so a later
//     note with the same id never merges into the dead lineage; a hidden
//     note's replica is dropped without a copy and a re-keyed one moves
//     (SPEC-ENTERPRISE §8.8, lib/note-loss.ts).

// Comment drafts, read markers and Pendente (SPEC-QUADRO-VIVO §10.5): a lazy chunk, off the shell.
const convLocal = () => import('./conv-local.ts');
import {
  offlineStore as defaultStore,
  scopeKey,
  withheldKey,
  type ConflictCopy,
  type OfflineStore,
  type ReplicaKey,
  type RescuedText,
  type Wipe,
} from './offline-store.ts';
import type { Unsent } from './sign-out.ts';
import { dropWaiting, endWipe, signedIn, startWipe, wipeFailed, wipeHere, wipeOn } from './wipe-debt.ts';
import { accounts as defaultAccounts, type AccountRegistry } from './accounts.svelte.ts';
import { books as defaultBooks, type BooksStore } from './books.svelte.ts';
import type { NoteSummary } from './types.ts';
import { fmt } from './i18n/core.svelte.ts';
import type { ChangesFetcher, FullListOpts, LackingNote, LossAccount, LossVerdict, ReadAccess, Tombstone, UnsureNote } from './note-loss.ts';
/** Tombstone verdicts and the /changes lookup (SPEC-ENTERPRISE §8.8): a lazy chunk. */
const noteLoss = () => import('./note-loss.ts');
import type { SentAs } from './send-lacking.ts';
import t from './i18n/catalog/sync.ts';
/** Reading positions live in a lazy chunk (SPEC-LEITURA §5); wipes load it on demand. */
const readingPositions = () => import('./reading/positions.ts').then((m) => m.positions);
/** What the person is asked about, as stored (lacks.ts). */
const lacksPart = () => import('./lacks.ts');
/** The persistent issue index (projects v2) goes with the replicas too (SPEC-PROJECTS-V2 §3.5); lazy. */
const issueIndexStore = () => import('./projects2/index-store.ts').then((m) => m.issueIndex);

export interface AccountLike {
  server_url: string;
  user_id: string;
}

export interface OfflineDeps {
  store?: OfflineStore;
  accounts?: AccountRegistry;
  books?: BooksStore;
  /** GET /changes on the book's account (tests inject a fake). */
  changes?: ChangesFetcher;
  /** May the book's account still read a note? (tests inject a fake). */
  canRead?: (vaultID: string, noteID: string) => Promise<ReadAccess>;
}

export interface Rescue {
  id: number;
  /** The account the text belongs to: it leaves this device with it. */
  scope: string;
  reason: 'session_ended' | 'revoked' | 'signed_out' | 'refused';
  items: RescuedText[];
  /** Notes whose text went and may not be offered: only how many. */
  withheld?: number;
  /** The stored text could not be read: there may have been more. */
  unread?: boolean;
}

const tells = (r: Rescue): boolean => !!(r.items.length || r.withheld || r.unread);

const listOf = (v: unknown): LackingNote[] => (Array.isArray(v) ? v : []);

export class OfflineCoordinator {
  /** `${scope}|${vaultID}` → note ids with unsent edits. */
  dirty = $state<Record<string, string[]>>({});
  /** The same for notes stored here that the server refuses, with no reason
   *  given: counted, never named, read or sent (CRDT-CLIENT-PROTOCOL §12.6.1). */
  withheld = $state.raw<Record<string, string[]>>({});
  /** Every withheld note, one with nothing stored here too. */
  unreadable = $state.raw<Record<string, string[]>>({});
  /** Conflict copies of the watched book (all its notes). */
  conflicts = $state<ConflictCopy[]>([]);
  /** Unsent text taken off the disk by a server-initiated wipe, held in
   *  memory only until the user downloads or discards it. */
  rescues = $state<Rescue[]>([]);
  /** Scopes of closed sessions held because this device could not store
   *  their text (lib/session-pool.ts). */
  held = $state<string[]>([]);
  /** Open sessions (lib/editor-boot.ts): one that cannot store here counts
   *  as "a enviar" while its edits wait, like a stored replica does. */
  open = $state.raw<ReadonlyArray<{ scope: string | null; pending: boolean; canStore: boolean }>>([]);
  browserOnline = $state(typeof navigator === 'undefined' ? true : navigator.onLine !== false);

  /** Notes of this device that a server restored from a backup does not
   *  have, until the person decides (components/LackingNotes.svelte). */
  lacks = $state.raw<ReadonlyArray<LackingNote & { scope: string; vaultID: string }>>([]);
  /** Up to which change the feed read a book (lib/sync.svelte.ts). */
  cursorOf: (vaultID: string) => number = () => 0;

  /** Accounts with offline captures to send (lib/projects2/pending.ts). */
  queued = $state.raw<string[]>([]);
  readonly store: OfflineStore;
  private accounts: AccountRegistry;
  private books: BooksStore;
  private readonly deps: OfflineDeps;
  private watched: { scope: string; vaultID: string } | null = null;
  private rescueSeq = 0;
  private refreshTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(deps: OfflineDeps = {}) {
    this.store = deps.store ?? defaultStore;
    this.accounts = deps.accounts ?? defaultAccounts;
    this.books = deps.books ?? defaultBooks;
    this.deps = deps;
    this.store.subscribe((scope, vaultID) => this.onStoreChange(scope, vaultID));
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => (this.browserOnline = true));
      window.addEventListener('offline', () => (this.browserOnline = false));
    }
  }

  // ---- scopes ----------------------------------------------------------------

  scopeOfAccount(a: AccountLike): string {
    return scopeKey(a.server_url, a.user_id);
  }

  /** Scope of the account the book for `vaultID` is bound to. */
  scopeForVault(vaultID: string): string | null {
    const b = this.books.bookForVault(vaultID);
    if (!b) return null;
    const a = this.accounts.get(this.books.accountKeyOf(b));
    return a?.user_id ? this.scopeOfAccount(a) : null;
  }

  keyFor(vaultID: string, noteID: string): ReplicaKey | null {
    const b = this.books.bookForVault(vaultID);
    if (!b) return null;
    const a = this.accounts.get(this.books.accountKeyOf(b));
    if (!a?.user_id) return null;
    return { origin: a.server_url, userID: a.user_id, vaultID, noteID };
  }

  /** The account the book is bound to now, with its own client: what one
   *  account is told is never filed under another. */
  private accountFor(vaultID: string): (LossAccount & { key: ReplicaKey }) | null {
    const b = this.books.bookForVault(vaultID);
    const key = this.keyFor(vaultID, '');
    if (!b || !key) return null;
    const account = this.books.accountKeyOf(b);
    return {
      key,
      scope: scopeKey(key.origin, key.userID),
      changes: this.deps.changes ?? (async (v, after) => this.accounts.client(account).getChanges(v, after)),
      canRead: this.deps.canRead ?? (async (v, n) => (await noteLoss()).readAccess(() => this.accounts.client(account).getNote(v, n))),
    };
  }

  // ---- pending -----------------------------------------------------------------

  /** Note ids of `vaultID` with unsent edits, minus `except`: those of the
   *  book's account, or of `scope`. */
  pendingNotes(vaultID: string, except: string | null = null, scope = this.scopeForVault(vaultID)): string[] {
    if (!scope) return [];
    const list = this.dirty[`${scope}|${vaultID}`] ?? [];
    return except ? list.filter((n) => n !== except) : list;
  }

  /** Unsent edits of signed-in accounts whose book is another account's now
   *  ("Trocar servidor") or left the list: they go out by their own account. */
  strays(): Array<{ account: string; vaultID: string }> {
    const out: Array<{ account: string; vaultID: string }> = [];
    for (const a of this.accounts.list) {
      if (a.status !== 'ok' || !a.user_id) continue;
      const scope = this.scopeOfAccount(a);
      for (const k of Object.keys(this.dirty)) {
        const vaultID = k.startsWith(scope + '|') ? k.slice(scope.length + 1) : '';
        if (vaultID && this.scopeForVault(vaultID) !== scope) out.push({ account: a.key, vaultID });
      }
    }
    return out;
  }

  /** The account has edits on their way to its server. A yes or no: the
   *  replicas know which notes are unsent, not how many edits. */
  hasUnsent(a: AccountLike): boolean {
    if (!a.user_id) return false;
    const scope = this.scopeOfAccount(a);
    return this.held.includes(scope) || this.queued.includes(scope) || this.open.some((s) => s.scope === scope && s.pending && !s.canStore) || Object.keys(this.dirty).some((k) => k.startsWith(scope + '|'));
  }

  async refreshDirty(scope: string, vaultID: string): Promise<void> {
    const hidden = await this.store.withheld(scope, vaultID);
    const ids = (await this.store.dirtyReplicas(scope, vaultID)).filter((r) => !hidden.has(withheldKey(r))).map((r) => r.noteID).sort();
    const k = `${scope}|${vaultID}`;
    if (hidden.size || this.unreadable[k]) this.unreadable = { ...this.unreadable, [k]: [...hidden] };
    const kept = hidden.size ? (await this.store.replicaNotes(scope, vaultID)).filter((noteID) => hidden.has(withheldKey({ vaultID, noteID }))) : [];
    if (kept.join('|') !== (this.withheld[k] ?? []).join('|')) {
      const { [k]: _, ...rest } = this.withheld;
      this.withheld = kept.length ? { ...rest, [k]: kept } : rest;
    }
    const prev = this.dirty[k] ?? [];
    if (prev.length === ids.length && prev.every((x, i) => x === ids[i])) return;
    const next = { ...this.dirty };
    if (ids.length) next[k] = ids;
    else delete next[k];
    this.dirty = next;
  }

  /** Load the dirty sets of every known book (boot). */
  async refreshAllDirty(): Promise<void> {
    const all = await this.store.listReplicas();
    const next: Record<string, string[]> = {};
    const kept: Record<string, string[]> = {};
    const hidden = new Map<string, Set<string>>();
    const unreadable: Record<string, string[]> = {};
    // Also of accounts with nothing stored here: a banner may hold their text.
    const scopes = new Set([...all.map((r) => r.scope), ...this.rescues.map((r) => r.scope), ...this.accounts.list.filter((a) => a.user_id).map((a) => this.scopeOfAccount(a))]);
    for (const s of scopes) {
      const h = await this.store.withheld(s);
      hidden.set(s, h);
      for (const n of h) (unreadable[`${s}|${n.slice(0, n.lastIndexOf('|'))}`] ??= []).push(n);
    }
    for (const r of all) {
      const k = `${r.scope}|${r.vaultID}`;
      if (hidden.get(r.scope)?.has(withheldKey(r))) (kept[k] ??= []).push(r.noteID);
      else if (r.dirty) (next[k] ??= []).push(r.noteID);
    }
    this.withheld = kept;
    this.unreadable = unreadable;
    for (const k of Object.keys(next)) next[k].sort();
    this.dirty = next;
  }

  private onStoreChange(scope: string, vaultID: string | null): void {
    const k = `${scope}|${vaultID ?? '*'}`;
    const t = this.refreshTimers.get(k);
    if (t) clearTimeout(t);
    this.refreshTimers.set(
      k,
      setTimeout(() => {
        this.refreshTimers.delete(k);
        if (this.accounts.list.some((a) => a.user_id && this.scopeOfAccount(a) === scope)) this.claim(scope);
        (vaultID ? this.refreshDirty(scope, vaultID) : this.refreshAllDirty()).catch((e) => console.warn('offline: pending list not read', e));
        if (this.watched && this.watched.scope === scope && (vaultID == null || this.watched.vaultID === vaultID)) {
          void this.reloadConflicts();
        }
      }, 30),
    );
  }

  // ---- conflicts -------------------------------------------------------------------

  async watchConflicts(vaultID: string | null): Promise<void> {
    const scope = vaultID ? this.scopeForVault(vaultID) : null;
    if (scope && vaultID && this.watched?.scope === scope && this.watched.vaultID === vaultID) return;
    this.watched = scope && vaultID ? { scope, vaultID } : null;
    await this.reloadConflicts();
  }

  async reloadConflicts(): Promise<void> {
    const w = this.watched;
    const hidden = w ? await this.store.withheld(w.scope, w.vaultID) : new Set<string>();
    const list = w ? (await this.store.listConflicts(w.scope, w.vaultID)).filter((c) => !hidden.has(withheldKey(c))) : [];
    if (w === this.watched) this.conflicts = list;
  }

  async discardConflict(id: string): Promise<void> {
    await this.store.deleteConflict(id);
    await this.reloadConflicts();
  }

  // ---- cached text / lists -----------------------------------------------------------

  /** Text of the persisted replica of a note (offline preview); null too
   *  while the server refuses the note. */
  async replicaText(vaultID: string, noteID: string): Promise<string | null> {
    const k = this.keyFor(vaultID, noteID);
    if (!k || (await this.store.isWithheld(k))) return null;
    const r = await this.store.loadReplica(k, false);
    return r ? r.text : null;
  }

  async saveNotesCache(vaultID: string, list: NoteSummary[]): Promise<void> {
    const scope = this.scopeForVault(vaultID);
    if (scope) await this.store.putCache(scope, `notes:${vaultID}`, list);
  }

  async loadNotesCache(vaultID: string): Promise<{ at: number; list: NoteSummary[] } | null> {
    const scope = this.scopeForVault(vaultID);
    if (!scope) return null;
    const c = await this.store.getCache<NoteSummary[]>(scope, `notes:${vaultID}`);
    if (!c || !Array.isArray(c.value)) return null;
    // Another tab may have written one back.
    const hidden = await this.store.withheld(scope, vaultID);
    return { at: c.at, list: hidden.size ? c.value.filter((n) => !hidden.has(withheldKey({ vaultID, noteID: n.id }))) : c.value };
  }

  // ---- tombstones ------------------------------------------------------------------------
  //
  // SPEC-ENTERPRISE §8.8 (T24): a note that left this user's view is not
  // always deleted. Only `reason: "deleted"` (or no reason, older
  // servers) may turn unsent text into a conflict copy; `hidden` drops the
  // replica without a copy (never offered for export); `rekeyed` moves it
  // to the note's new id.

  /** Latest tombstone seen per `${scope}|${vaultID}|${noteID}` (from catch-ups),
   *  so an editor that meets a 404 need not read /changes again. */
  readonly tombstones = new Map<string, Tombstone & { after?: number }>();

  /** Notes that left the server's list (GET /changes `deleted`, read from
   *  change `after` on). */
  async onNotesDeleted(vaultID: string, entries: readonly Tombstone[], after: number): Promise<void> {
    // The account now: the book may be bound to another before this ends.
    const own = this.keyFor(vaultID, '');
    if (!own || !entries.length) return;
    await (await lacksPart()).onNotesDeleted(this, own, entries, after);
  }

  /** The book was read up to change `seq`, and has `ids`; `served`: those the
   *  server gave just now, asked at `asOf`. */
  async onSeen(vaultID: string, ids: Iterable<string>, seq: number, clamp = false, served: Iterable<string> = ids, asOf?: number): Promise<void> {
    const own = this.accountFor(vaultID);
    if (own) await (await noteLoss()).onSeen(this, own, vaultID, ids, seq, clamp, served, asOf);
  }

  /** An editor's server answered for the note, which was alive at `seq`. */
  async noteSeen(k: ReplicaKey, seq: number): Promise<void> {
    await this.store.markSeen(scopeKey(k.origin, k.userID), k.vaultID, [k.noteID], seq);
  }

  /** How many notes of the book are withheld here. */
  withheldCount(vaultID: string): number {
    return this.withheldNotes(vaultID).length;
  }

  withheldNotes(vaultID: string): string[] {
    const scope = this.scopeForVault(vaultID);
    return (scope && this.withheld[`${scope}|${vaultID}`]) || [];
  }

  /** The server refuses these notes and nothing says why. Their text stays,
   *  out of reach; what names them elsewhere goes. `unsure`: the same, until
   *  the server's history can be read. */
  async withhold(scope: string, vaultID: string, refused: string[], unsure: UnsureNote[] = []): Promise<void> {
    const noteIDs = [...refused, ...unsure.map((n) => n.noteID)];
    if (refused.length) await this.store.markWithheld(scope, vaultID, refused);
    // Off the screen before anything loads.
    this.lacks = this.lacks.filter((l) => l.scope !== scope || l.vaultID !== vaultID || !noteIDs.includes(l.noteID));
    await (await lacksPart()).unname(this, this.accounts, scope, vaultID, noteIDs, unsure);
  }

  /** May this device's replica be used? A withheld one only after the server
   *  serves the note again. */
  async usable(k: ReplicaKey, canRead: () => Promise<ReadAccess>): Promise<boolean> {
    if (!(await this.store.isWithheld(k))) return true;
    if ((await canRead().catch(() => 'unknown')) !== 'yes') return false;
    await this.store.markWithheld(scopeKey(k.origin, k.userID), k.vaultID, [], [k.noteID]);
    return true;
  }

  async lackingIDs(scope: string, vaultID: string): Promise<string[]> {
    return (await this.storedLacks(scope, vaultID)).map((n) => n.noteID);
  }

  async storedLacks(scope: string, vaultID: string): Promise<LackingNote[]> {
    return listOf((await this.store.getCache<LackingNote[]>(scope, `lacking:${vaultID}`).catch(() => null))?.value);
  }

  /** `LossHost.lacking`. Kept on the device: once the server moves on,
   *  nothing else would tell these notes from hidden ones. */
  async lacking(scope: string, vaultID: string, notes: LackingNote[]): Promise<void> {
    await (await lacksPart()).lacking(this, scope, vaultID, notes);
  }

  async setLacks(scope: string, vaultID: string, next: (was: LackingNote[]) => LackingNote[]): Promise<void> {
    await (await lacksPart()).setLacks(this, scope, vaultID, next);
  }

  /** "Agora não": not asked again in this tab; the text stays. */
  readonly later = new Set<string>();
  dismissLacks(vaultID: string): void {
    for (const l of this.lacks) if (l.vaultID === vaultID) this.later.add(`${l.scope}|${vaultID}|${l.noteID}`);
    this.lacks = this.lacks.filter((l) => l.vaultID !== vaultID);
  }

  /** The person asked: the text goes to the server as a new note
   *  (send-lacking.ts). `to`: the folder they said yes to. */
  async sendAsNew(l: LackingNote & { scope: string; vaultID: string }, to?: string): Promise<SentAs> {
    return (await import('./send-lacking.ts')).sendFor(this, this.accounts, this.books, l, to);
  }

  /** The text of a note the server lacks, to download. */
  async lackingText(l: { vaultID: string; noteID: string; title: string }): Promise<RescuedText | null> {
    return (await lacksPart()).lackingText(this, l);
  }

  /** A successful FULL note list: replicas of notes missing from it, and
   *  that the server refuses, go (§8.8). Returns the ones it still serves. */
  async onFullList(vaultID: string, list: NoteSummary[], o?: FullListOpts): Promise<NoteSummary[]> {
    // The account now: the book may be bound to another before this ends.
    const own = this.accountFor(vaultID);
    if (!own) return [];
    return (await lacksPart()).onFullList(this, own, list, o);
  }

  /** `vault.updated{fields:["folders"]}` (§8.8); the caller resyncs. */
  async onFoldersChanged(vaultID: string): Promise<void> {
    // No longer on offer, whatever the storage answers.
    const scope = this.scopeForVault(vaultID);
    this.lacks = this.lacks.filter((l) => l.scope !== scope || l.vaultID !== vaultID);
    // Before the lazy part, which may not load.
    if (scope) await this.store.oweRules(scope, vaultID).catch((e) => console.warn('offline: folder rules', e));
    await (await noteLoss()).onFoldersChanged(this, vaultID);
  }

  /** Close 4410 `access_lost`: replica and conflict copies go, no export.
   *  `key`: the session's own account, whatever the book is bound to now. */
  async onAccessLost(vaultID: string, noteID: string, key?: ReplicaKey): Promise<void> {
    await (await noteLoss()).onAccessLost(this, vaultID, noteID, key);
  }

  /** What an editor that met a 404 / 4404 does with its unsent text. */
  async goneVerdict(vaultID: string, noteID: string, own: LossAccount | null = this.accountFor(vaultID)): Promise<LossVerdict> {
    if (!own) return { kind: 'keep' };
    return (await (await noteLoss()).lossVerdicts(this, own, vaultID, [noteID])).get(noteID) ?? { kind: 'keep' };
  }

  // ---- wipes (LGPD) ------------------------------------------------------------------------

  /** Unsent text of an account (sign-out warning / export), read by the part
   *  of the app that asks (sign-out.ts). */
  async unsentOf(a: AccountLike): Promise<Unsent> {
    return (await import('./sign-out.ts')).readUnsent(this, a);
  }

  /** Wipe every replica, cache and conflict copy of an account. For a
   *  server-initiated end (session.ended) the unsent text is kept in
   *  memory for export; for a sign-out the caller already offered it.
   *  `key`: its marker, when that was written already. */
  wipeAccount(a: AccountLike, reason: Rescue['reason'], key?: string): Promise<RescuedText[]> {
    return this.wipe(this.scopeOfAccount(a), undefined, reason, key);
  }

  /** `vault.revoked`. SPEC-ENTERPRISE T24: when access was lost (not the
   *  book deleted) the replicas go without an export offer: the text
   *  holds content the account may no longer read. */
  wipeVault(a: AccountLike, vaultID: string, reason = 'deleted'): Promise<RescuedText[]> {
    return this.wipe(this.scopeOfAccount(a), vaultID, reason === 'deleted' ? 'revoked' : null);
  }

  /** Wipes that left something in this browser: said by the tab that did
   *  them, until it is gone or the person has read it. */
  unerased = $state.raw<string[]>([]);

  /** The stored text goes first, and nothing that fails, or does not load,
   *  keeps the rest. What is left is tried again here and at the next start.
   *  `key`: its marker (wipe-debt.ts); called off, what is stored stays, and
   *  what this tab has in memory goes unless it was called off in this tab.
   *  `was`: tried before. `say`: why, to the person; null offers nothing and
   *  says nothing. */
  async wipe(scope: string, vaultID: string | undefined, say: Rescue['reason'] | null, key = startWipe(scope, vaultID, say), was?: { stored?: boolean; tries?: number }): Promise<RescuedText[]> {
    const still = () => wipeOn(key);
    const withheld = new Set<string>();
    // By what is known now: which notes are withheld goes with the rest, and
    // the banner must not offer them for that.
    const known = this.unreadable;
    const may = (i: RescuedText): boolean => {
      const ok = this.may(scope, i, known);
      if (!ok) withheld.add(withheldKey(i));
      return ok;
    };
    const ours = (vault: string) => vaultID == null || vault === vaultID;
    if (this.rescues.some((r) => r.scope === scope)) {
      this.rescues = this.rescues.map((r) => (r.scope === scope ? { ...r, items: r.items.filter((i) => !ours(i.vaultID) || may(i)) } : r)).filter(tells);
    }
    this.lacks = this.lacks.filter((l) => l.scope !== scope || !ours(l.vaultID));
    const w: Wipe = { still, withheld };
    const items = was && (was.stored || !still()) ? [] : (await (vaultID == null ? this.store.wipeScope(scope, w) : this.store.wipeVault(scope, vaultID, w))).filter(may);
    const stored = w.erased !== false;
    let ok = stored;
    const also = async (run: () => Promise<void>): Promise<void> => {
      try {
        await run();
      } catch (e) {
        ok = false;
        console.warn('offline: not all erased', e);
      }
    };
    // Comment drafts, read markers and Pendente (SPEC-QUADRO-VIVO §10.5).
    await also(async () => {
      const conv = await convLocal();
      if (!wipeHere(key)) return;
      items.push(...conv.convDrafts(scope, vaultID));
      conv.wipeConv(scope, vaultID, still());
    });
    // Reading positions (SPEC-LEITURA §5) and the issue index go too.
    for (const load of [readingPositions, issueIndexStore]) {
      await also(async () => {
        const s = await load();
        if (still()) await (vaultID == null ? s.wipeScope(scope) : s.wipeVault(scope, vaultID));
      });
    }
    const said = this.unerased.includes(key);
    this.unerased = this.unerased.filter((k) => k !== key);
    if (ok || !wipeHere(key)) endWipe(key);
    else {
      const kept = wipeFailed(key, stored);
      const tries = was?.tries ?? 0;
      if (!was || said) this.unerased = [...this.unerased, key];
      // Without a marker the others see, only soon: nobody can have signed in
      // again elsewhere by then.
      if (tries < (kept ? 2 : 1)) setTimeout(() => {
        if (wipeHere(key)) void this.wipe(scope, vaultID, say, key, { stored, tries: tries + 1 });
        else this.unerased = this.unerased.filter((k) => k !== key);
      }, tries ? 30_000 : 2_000);
    }
    if (say === 'signed_out' || !say) this.dropRescues(scope, vaultID);
    else {
      // Said once, not at every start that cannot open the storage either; and
      // nothing is lost when it was called off.
      const unread = !!w.unread && w.erased !== null && (!was || !!w.erased);
      if (items.length || withheld.size || unread) this.pushRescue(say, items, scope, withheld.size, unread);
    }
    return say ? items : [];
  }

  /** Comments its server did not take yet go now, if any wait. */
  sendWaiting(a: AccountLike): void {
    dropWaiting();
    void convLocal().then((m) => m.sendWaiting(this.scopeOfAccount(a))).catch((e) => console.warn('offline: comments not sent', e));
  }

  /** The account is (back) on this device: its scope may persist again. */
  allowAccount(a: AccountLike): void {
    const scope = this.scopeOfAccount(a);
    // A wipe that did not end: now, before anything new is written, or never.
    if (signedIn(scope)) void this.store.erase(scope);
    this.store.allowScope(scope);
    this.claim(scope);
  }

  /** Its account is here: the count of its unsent text without it is off. */
  private claim(scope: string): void {
    void import('./unowned.ts').then((m) => m.claim(scope), () => {});
  }

  /** Boot: what an earlier page left to erase, and rows of accounts that left
   *  the device. Not when the accounts could not be read. */
  async sweep(): Promise<void> {
    dropWaiting(); // before anything can send them
    try {
      if (!this.accounts.unread) await (await import('./offline-sweep.ts')).sweep(this, this.accounts);
    } catch (e) {
      console.warn('offline: sweep failed', e);
    } finally {
      await this.refreshAllDirty().catch((e) => console.warn('offline: pending list not read', e));
    }
  }

  /** Text the server refused for good and this device could not store. */
  rescueUnsent(item: RescuedText, scope: string): void {
    this.pushRescue('refused', [item], scope);
  }

  /** What the download banner offers: only text of accounts on this device.
   *  Somebody else who signs in under the same name never sees the rest. */
  get offers(): Rescue[] {
    const here = new Set(this.accounts.list.filter((a) => a.user_id).map((a) => this.scopeOfAccount(a)));
    return this.rescues
      .filter((r) => here.has(r.scope))
      .map((r) => (r.items.every((i) => this.may(r.scope, i)) ? r : { ...r, items: r.items.filter((i) => this.may(r.scope, i)) }))
      .filter(tells);
  }

  /** Not what the server withholds, as far as this tab knows; it comes back
   *  with the note. */
  may(scope: string, i: RescuedText, known = this.unreadable): boolean {
    return !known[`${scope}|${i.vaultID}`]?.includes(withheldKey(i));
  }

  private pushRescue(reason: Rescue['reason'], items: RescuedText[], scope: string, withheld = 0, unread = false): void {
    this.rescues = [...this.rescues, { id: ++this.rescueSeq, scope, reason, items, withheld, unread }];
  }

  /** Signed out, or no longer allowed to read (T24): the offer goes. */
  dropRescues(scope: string, vaultID?: string, noteID?: string): void {
    const goes = (r: Rescue, i: RescuedText) => r.scope === scope && (vaultID == null || i.vaultID === vaultID) && (noteID == null || i.noteID === noteID);
    const all = (r: Rescue) => r.scope === scope && vaultID == null;
    if (!this.rescues.some((r) => all(r) || r.items.some((i) => goes(r, i)))) return;
    this.rescues = this.rescues.filter((r) => !all(r)).map((r) => ({ ...r, items: r.items.filter((i) => !goes(r, i)) })).filter(tells);
  }

  dismissRescue(id: number): void {
    this.rescues = this.rescues.filter((r) => r.id !== id);
  }
}

// ---- export helpers ---------------------------------------------------------------

/** One markdown file with every rescued text, headed by its origin. */
export function bundleMarkdown(items: RescuedText[]): string {
  if (items.length === 1) return items[0].text;
  return items
    .map((i) => `<!-- ${fmt(t.rescue.bundleHeader, { vault: i.vaultID, note: i.noteID })} -->\n# ${i.title || i.noteID}\n\n${i.text}\n`)
    .join('\n---\n\n');
}

export function exportFilename(items: RescuedText[], now = new Date()): string {
  if (items.length === 1) return `${items[0].noteID.replace(/[^\w.-]+/g, '_')}.local.md`;
  return fmt(t.rescue.bundleFile, { date: now.toISOString().slice(0, 10) });
}

/** Hand a text file to the browser (no network, blob: URL). */
export function downloadText(filename: string, text: string): void {
  if (typeof document === 'undefined') return;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const offline = new OfflineCoordinator();
