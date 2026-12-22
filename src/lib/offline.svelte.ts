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
  type ConflictCopy,
  type OfflineStore,
  type ReplicaKey,
  type RescuedText,
} from './offline-store.ts';
import { accounts as defaultAccounts, type AccountRegistry } from './accounts.svelte.ts';
import { books as defaultBooks, type BooksStore } from './books.svelte.ts';
import type { NoteSummary } from './types.ts';
import { fmt } from './i18n/core.svelte.ts';
import type { ChangesFetcher, FullListOpts, LossAccount, LossVerdict, ReadAccess, Tombstone } from './note-loss.ts';
/** Tombstone verdicts and the /changes lookup (SPEC-ENTERPRISE §8.8): a lazy chunk. */
const noteLoss = () => import('./note-loss.ts');
import t from './i18n/catalog/sync.ts';
/** Reading positions live in a lazy chunk (SPEC-LEITURA §5); wipes load it on demand. */
const readingPositions = () => import('./reading/positions.ts').then((m) => m.positions);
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
}

export class OfflineCoordinator {
  /** `${scope}|${vaultID}` → note ids with unsent edits. */
  dirty = $state<Record<string, string[]>>({});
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

  /** Accounts with offline captures to send (lib/projects2/pending.ts). */
  queued = $state.raw<string[]>([]);
  readonly store: OfflineStore;
  private accounts: AccountRegistry;
  private books: BooksStore;
  readonly changes: ChangesFetcher;
  readonly canRead: (vaultID: string, noteID: string) => Promise<ReadAccess>;
  private watched: { scope: string; vaultID: string } | null = null;
  private rescueSeq = 0;
  private refreshTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(deps: OfflineDeps = {}) {
    this.store = deps.store ?? defaultStore;
    this.accounts = deps.accounts ?? defaultAccounts;
    this.books = deps.books ?? defaultBooks;
    this.changes = deps.changes ?? ((v, after) => import('./api.ts').then((m) => m.getChanges(v, after)));
    this.canRead = deps.canRead ?? (async (v, n) => {
      const b = this.books.bookForVault(v);
      if (!b) return 'unknown';
      const c = this.accounts.client(this.books.accountKeyOf(b));
      return (await noteLoss()).readAccess(() => c.getNote(v, n));
    });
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
    const ids = (await this.store.dirtyReplicas(scope, vaultID)).map((r) => r.noteID).sort();
    const k = `${scope}|${vaultID}`;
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
    for (const r of all) if (r.dirty) (next[`${r.scope}|${r.vaultID}`] ??= []).push(r.noteID);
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
    const list = w ? await this.store.listConflicts(w.scope, w.vaultID) : [];
    if (w === this.watched) this.conflicts = list;
  }

  async discardConflict(id: string): Promise<void> {
    await this.store.deleteConflict(id);
    await this.reloadConflicts();
  }

  // ---- cached text / lists -----------------------------------------------------------

  /** Text of the persisted replica of a note (offline preview). */
  async replicaText(vaultID: string, noteID: string): Promise<string | null> {
    const k = this.keyFor(vaultID, noteID);
    if (!k) return null;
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
    return c && Array.isArray(c.value) ? { at: c.at, list: c.value } : null;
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
  readonly tombstones = new Map<string, Tombstone>();

  /** Notes that left the server's list (GET /changes `deleted`). */
  async onNotesDeleted(vaultID: string, entries: Array<Tombstone | string>): Promise<void> {
    if (entries.length) await (await noteLoss()).onNotesDeleted(this, vaultID, entries);
  }

  /** A successful FULL note list: replicas of notes missing from it, and
   *  that the server refuses, go (§8.8). Returns the ones it still serves. */
  async onFullList(vaultID: string, list: NoteSummary[], o?: FullListOpts): Promise<NoteSummary[]> {
    return (await noteLoss()).onFullList(this, vaultID, list, o);
  }

  /** `vault.updated{fields:["folders"]}` (§8.8); the caller resyncs. */
  async onFoldersChanged(vaultID: string): Promise<void> {
    await (await noteLoss()).onFoldersChanged(this, vaultID);
  }

  /** Close 4410 `access_lost`: replica and conflict copies go, no export.
   *  `key`: the session's own account, whatever the book is bound to now. */
  async onAccessLost(vaultID: string, noteID: string, key?: ReplicaKey): Promise<void> {
    await (await noteLoss()).onAccessLost(this, vaultID, noteID, key);
  }

  /** What an editor that met a 404 / 4404 does with its unsent text. */
  async goneVerdict(vaultID: string, noteID: string, own?: LossAccount): Promise<LossVerdict> {
    return (await (await noteLoss()).lossVerdicts(this, vaultID, [noteID], own)).get(noteID) ?? { kind: 'keep' };
  }

  // ---- wipes (LGPD) ------------------------------------------------------------------------

  /** Unsent text of an account (sign-out warning / export). */
  async pendingForAccount(a: AccountLike): Promise<RescuedText[]> {
    return (await this.unsentOf(a)).items;
  }

  /** The same, plus whether this device's storage could not be read: what
   *  the live sessions hold is there either way. */
  async unsentOf(a: AccountLike): Promise<{ items: RescuedText[]; unchecked: boolean }> {
    const scope = this.scopeOfAccount(a);
    // Live sessions first: their text is newer than the stored row, and
    // without storage it is the only copy.
    const items: RescuedText[] = this.store.attachedUnsent(scope);
    const live = new Set(items.map((i) => `${i.vaultID}|${i.noteID}`));
    // Waiting in the download banner: a sign-out takes it away too. Another
    // version of the note may be stored: both count.
    items.push(...this.rescues.filter((r) => r.scope === scope).flatMap((r) => r.items));
    let unchecked = false;
    const read = async (fn: () => Promise<void>): Promise<void> => {
      try {
        await fn();
      } catch (e) {
        unchecked = true;
        console.warn('offline: unsent text could not be read', e);
      }
    };
    await read(async () => {
      for (const r of await this.store.dirtyReplicas(scope)) {
        if (!live.has(`${r.vaultID}|${r.noteID}`)) items.push({ vaultID: r.vaultID, noteID: r.noteID, text: r.text });
      }
    });
    await read(async () => {
      for (const c of await this.store.listConflicts(scope)) items.push({ vaultID: c.vaultID, noteID: c.noteID, title: c.title, text: c.text });
    });
    await read(async () => void items.push(...(await convLocal()).convDrafts(scope)));
    return { items, unchecked };
  }

  /** Wipe every replica, cache and conflict copy of an account. For a
   *  server-initiated end (session.ended) the unsent text is kept in
   *  memory for export; for a sign-out the caller already offered it. */
  async wipeAccount(a: AccountLike, reason: Rescue['reason']): Promise<RescuedText[]> {
    const conv = await convLocal();
    const drafts = conv.convDrafts(this.scopeOfAccount(a));
    const items = [...(await this.store.wipeScope(this.scopeOfAccount(a))), ...drafts];
    await (await readingPositions()).wipeScope(this.scopeOfAccount(a)); // reading positions go with the replicas (SPEC-LEITURA §5)
    await (await issueIndexStore()).wipeScope(this.scopeOfAccount(a));
    conv.wipeConvScope(this.scopeOfAccount(a)); // comment drafts, read markers and Pendente (SPEC-QUADRO-VIVO §10.5)
    if (reason === 'signed_out') this.dropRescues(this.scopeOfAccount(a));
    else if (items.length) this.pushRescue(reason, items, this.scopeOfAccount(a));
    return items;
  }

  /** `vault.revoked`. SPEC-ENTERPRISE T24: when access was lost (not the
   *  book deleted) the replicas go without an export offer: the text
   *  holds content the account may no longer read. */
  async wipeVault(a: AccountLike, vaultID: string, reason = 'deleted'): Promise<RescuedText[]> {
    const conv = await convLocal();
    const drafts = conv.convDrafts(this.scopeOfAccount(a), vaultID);
    const items = [...(await this.store.wipeVault(this.scopeOfAccount(a), vaultID)), ...drafts];
    await (await readingPositions()).wipeVault(this.scopeOfAccount(a), vaultID);
    await (await issueIndexStore()).wipeVault(this.scopeOfAccount(a), vaultID);
    conv.wipeConvVault(this.scopeOfAccount(a), vaultID);
    if (reason !== 'deleted') {
      this.dropRescues(this.scopeOfAccount(a), vaultID);
      return [];
    }
    if (items.length) this.pushRescue('revoked', items, this.scopeOfAccount(a));
    return items;
  }

  /** Comments its server did not take yet go now, if any wait. */
  sendWaiting(a: AccountLike): void {
    void convLocal().then((m) => m.sendWaiting(this.scopeOfAccount(a))).catch((e) => console.warn('offline: comments not sent', e));
  }

  /** The account is (back) on this device: its scope may persist again. */
  allowAccount(a: AccountLike): void {
    this.store.allowScope(this.scopeOfAccount(a));
    this.claim(this.scopeOfAccount(a));
  }

  /** Its account is here: the count of its unsent text without it is off. */
  private claim(scope: string): void {
    void convLocal().then((m) => m.claim(scope), () => {});
  }

  /** Boot: rows of accounts that left the device are swept. */
  async sweep(): Promise<void> {
    if (this.accounts.unread) return this.refreshAllDirty().catch((e) => console.warn('offline: sweep failed', e));
    const known = new Set(this.accounts.known.filter((a) => a.user_id).map((a) => this.scopeOfAccount(a)));
    try {
      const over = (await convLocal()).sweepConvLocal(known, undefined, await this.store.unsentScopes());
      await this.store.sweepOrphans(known, over);
      await (await readingPositions()).sweepOrphans(known);
      await (await issueIndexStore()).sweepOrphans(known);
      await this.refreshAllDirty();
    } catch (e) {
      console.warn('offline: sweep failed', e);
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
    return this.rescues.filter((r) => here.has(r.scope));
  }

  private pushRescue(reason: Rescue['reason'], items: RescuedText[], scope: string): void {
    this.rescues = [...this.rescues, { id: ++this.rescueSeq, scope, reason, items }];
  }

  /** Signed out, or no longer allowed to read (T24): the offer goes. */
  dropRescues(scope: string, vaultID?: string, noteID?: string): void {
    const goes = (r: Rescue, i: RescuedText) => r.scope === scope && (vaultID == null || i.vaultID === vaultID) && (noteID == null || i.noteID === noteID);
    if (!this.rescues.some((r) => r.items.some((i) => goes(r, i)))) return;
    this.rescues = this.rescues.map((r) => ({ ...r, items: r.items.filter((i) => !goes(r, i)) })).filter((r) => r.items.length);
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
