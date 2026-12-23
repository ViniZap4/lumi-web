// Reactive notes store per vault. Hydrates on vault selection; tracks
// the focused note and its rendered content. Slice 4.2 is read-only;
// 4.3 adds mutating actions (create/edit/delete), 4.4 swaps the
// editor for a Yjs-bound CodeMirror.

import { rememberNoteCount } from './book-counts.ts';
import { ApiError, type NoteSummary, type NoteContent } from './types.ts';
import * as api from './api.ts';
import { isNetworkError } from './api.ts';
import t from './i18n/catalog/sync.ts';
import { errorMessage } from './error-message.ts';
import { kinds } from './kind-index.svelte.ts';
import { mergeByID, reallyGone } from './note-merge.ts';
import { noteAccess } from './note-access.svelte.ts';
import type { Ask, FullListOpts, NoteAnswer } from './note-loss.ts';

/** Offline hooks (lib/offline.svelte.ts). Injected so this store keeps
 *  no dependency on the books/accounts graph. */
export interface NotesOfflineHooks {
  loadNotesCache(vaultID: string): Promise<{ at: number; list: NoteSummary[] } | null>;
  saveNotesCache(vaultID: string, list: NoteSummary[]): Promise<void>;
  onFullList(vaultID: string, list: NoteSummary[], o: FullListOpts): Promise<NoteSummary[] | void>;
  replicaText(vaultID: string, noteID: string): Promise<string | null>;
  /** Up to which change the feed read the book. */
  cursorOf?(vaultID: string): number;
}

// Request sequencing
// -------------------
// Every async action captures a ticket before awaiting and re-checks
// it afterwards; a stale response (the user switched vault/note, or a
// newer refresh started) is dropped instead of overwriting newer
// state. In-flight fetches that became irrelevant are also aborted so
// they stop consuming bandwidth.
//
//   - `vaultEpoch` bumps on every vault switch and invalidates
//     everything started under the previous vault.
//   - `listSeq` orders list fetches (refresh); only the newest wins.
//   - `contentSeq` orders content fetches (select / update refetch).

/** Server page size cap (internal/notes maxLimit). */
export const PAGE_SIZE = 200;
/** Pages fetched concurrently after the first full page. */
const PAGE_CONCURRENCY = 4;
/** Hard stop (100k notes) against a server that ignores `offset`. */
const MAX_PAGES = 500;
/** Rows asked for one by one after a full list left them out (the rest of
 *  the round's ASK_MAX is for offline replicas). */
const MAX_MISSING = 100;

interface MissingRound {
  stop: AbortController;
  left: Set<string>;
  /** The list was read after a folder rule changed. */
  rules: boolean;
  /** With `rules`: the notes listed before it. */
  before: string[];
  done: boolean;
}

class NotesStore {
  vaultID = $state<string | null>(null);

  // `$state.raw`: the list is only ever replaced, never mutated in
  // place, and deep-proxying 10k summaries would cost more than the
  // whole tree derivation. Every write below is a reassignment.
  list = $state.raw<NoteSummary[]>([]);
  loadingList = $state(false);
  /** Initial load published the first page; later pages still loading. */
  loadingMore = $state(false);
  listError = $state<string | null>(null);
  // HTTP status behind listError (null for non-API failures). Lets the
  // view special-case 403 — e.g. a federated replica whose home server
  // hasn't granted this account access yet — without string-matching.
  listErrorStatus = $state<number | null>(null);
  /** The list shown is the last-known cache (offline / not refreshed
   *  yet); `staleAt` is when it was fetched. */
  stale = $state(false);
  staleAt = $state<number | null>(null);
  /** The content shown comes from the local replica, not the server. */
  contentStale = $state(false);
  offlineHooks: NotesOfflineHooks | null = null;
  /** The open note left the book from elsewhere (feed / a fresh list,
   *  not a delete made here). Return true to keep it open (it holds
   *  edits not yet sent); false lets it close. `rules`: a folder rule may
   *  have hidden it (SPEC-ENTERPRISE §8.8). */
  onSelectedGone: ((vaultID: string, id: string, was: NoteSummary | null, rules: boolean) => boolean) | null = null;
  /** A list read under a folder rule settled with no resync waiting for it
   *  (the resync's own list had failed): say what was hidden. */
  onOwedRules: ((vaultID: string, before: string[], now: string[]) => unknown) | null = null;
  /** Ends when the rows the last full list left out are settled. */
  settled: Promise<void> = Promise.resolve();
  /** The round asking for them, and the ids that left meanwhile. */
  private missing: MissingRound | null = null;
  /** The newest `refresh`. */
  private refreshing: Promise<void> = Promise.resolve();
  /** A network list arrived for the current vault. */
  private fresh = false;
  /** Rows shown from this device's cache, or kept open though the server's
   *  list lacks them. */
  private unserved = new Set<string>();
  /** The ids of the list the server gave. */
  served(): string[] {
    return this.list.filter((n) => !this.unserved.has(n.id)).map((n) => n.id);
  }

  selectedID = $state<string | null>(null);
  selected = $derived<NoteSummary | null>(
    this.selectedID == null ? null : this.list.find((n) => n.id === this.selectedID) ?? null,
  );

  content = $state<NoteContent | null>(null);
  loadingContent = $state(false);
  contentError = $state<string | null>(null);
  /** `updated_at` of the selected note's list entry when `content` was
   *  loaded. A newer one (live feed) means `content` is behind. */
  private contentVersion: string | null = null;
  /** The text of a live session this tab holds for the note, if any
   *  (set by editor-boot): a feed refresh then costs no round trip. */
  liveBody: ((vaultID: string, noteID: string) => string | null) | null = null;

  private vaultEpoch = 0;
  private listSeq = 0;
  private contentSeq = 0;
  private listAbort: AbortController | null = null;
  private contentAbort: AbortController | null = null;

  /** Switch to a vault: clears state, fetches list. Idempotent. */
  async openVault(vaultID: string | null): Promise<void> {
    if (this.vaultID === vaultID) return;
    this.vaultEpoch++;
    if (this.missing?.rules && !this.missing.done && this.vaultID) noteAccess.owe(this.vaultID);
    this.missing?.stop.abort();
    this.missing = null;
    this.abortList();
    this.abortContent();
    this.vaultID = vaultID;
    this.list = [];
    this.selectedID = null;
    this.content = null;
    this.listError = null;
    this.listErrorStatus = null;
    this.contentError = null;
    this.loadingList = false;
    this.loadingContent = false;
    this.stale = false;
    this.staleAt = null;
    this.contentStale = false;
    this.fresh = false;
    this.unserved.clear();
    if (vaultID == null) return;
    const epoch = this.vaultEpoch;
    const r = this.refresh();
    // Show the last-known list right away (marked stale) while the
    // network answers — or instead of it, when offline.
    void this.loadCached(vaultID, epoch);
    await r;
  }

  private async loadCached(vaultID: string, epoch: number): Promise<void> {
    let c: { at: number; list: NoteSummary[] } | null = null;
    try {
      c = (await this.offlineHooks?.loadNotesCache(vaultID)) ?? null;
    } catch {
      return;
    }
    if (!c || epoch !== this.vaultEpoch || vaultID !== this.vaultID) return;
    // A fresh list (or one already published by a running refresh) wins.
    if (this.fresh || (this.list.length > 0 && !this.stale)) return;
    if (this.listError && !this.stale && this.listErrorStatus !== 0) return;
    this.list = c.list;
    this.unserved = new Set(c.list.map((n) => n.id));
    kinds.learnList(vaultID, c.list);
    this.stale = true;
    this.staleAt = c.at;
    if (this.listErrorStatus === 0) {
      this.listError = null;
      this.listErrorStatus = null;
    }
  }

  /** Resolves once no list is loading and the last one is settled, however
   *  many refreshes replaced each other meanwhile (or the book was left). */
  async idle(): Promise<void> {
    const vaultID = this.vaultID;
    while (this.vaultID === vaultID) {
      const r = this.refreshing;
      await r;
      const s = this.settled;
      await s;
      if (r === this.refreshing && s === this.settled) return;
    }
  }

  refresh(): Promise<void> {
    return (this.refreshing = this.load());
  }

  private async load(): Promise<void> {
    const vaultID = this.vaultID;
    if (vaultID == null) return;
    const seq = ++this.listSeq;
    this.abortList();
    const ctrl = new AbortController();
    this.listAbort = ctrl;
    this.loadingList = true;
    this.listError = null;
    this.listErrorStatus = null;
    const at = this.offlineHooks?.cursorOf?.(vaultID) ?? 0;
    const since = Date.now();
    try {
      const all = await this.fetchAll(vaultID, ctrl.signal, () => seq === this.listSeq && vaultID === this.vaultID);
      if (seq !== this.listSeq || vaultID !== this.vaultID) return;
      const prevList = this.list;
      // The open note stays until the server says it is gone.
      const id = this.selectedID;
      const open = id && !all.some((n) => n.id === id) ? id : null;
      const row = open && prevList.find((n) => n.id === open);
      this.list = row ? [...all, row] : all;
      this.unserved = new Set(row ? [row.id] : []);
      // The CT3 `meta` (SPEC-CORES-TIPOS §3.1) feeds the kind index.
      kinds.learnList(vaultID, all);
      if (this.selectedID && all.some((n) => n.id === this.selectedID)) void this.refreshContent(this.selectedID);
      rememberNoteCount(vaultID, all.length);
      this.fresh = true;
      this.stale = false;
      this.staleAt = null;
      void this.offlineHooks?.saveNotesCache(vaultID, all).catch(() => {});
      this.settled = this.settleMissing(vaultID, all, prevList, open, at, since);
    } catch (e) {
      if (seq !== this.listSeq || vaultID !== this.vaultID || isAbort(e)) return;
      if (isNetworkError(e) && this.list.length > 0) {
        // Offline: keep what we have (cache or the previous fetch).
        this.stale = true;
        this.staleAt ??= Date.now();
        return;
      }
      this.listError = describeError(e);
      this.listErrorStatus = e instanceof ApiError ? e.status : null;
    } finally {
      if (seq === this.listSeq) {
        this.loadingList = false;
        this.loadingMore = false;
        this.listAbort = null;
      }
    }
  }

  /**
   * Known notes missing from a full list: deleted, hidden, or skipped by
   * the offset pages. Each is asked for (bounded, note-loss.ts): served, it
   * joins the list; refused, it is gone. No answer: the open note and the
   * replicas stay, except after a folder rule, where what the server does
   * not show again closes (SPEC-ENTERPRISE §8.8).
   */
  private async settleMissing(vaultID: string, all: NoteSummary[], prev: readonly NoteSummary[], open: string | null, at: number, since: number): Promise<void> {
    // A round this one replaces hands over what it had not settled.
    const was = this.missing;
    const carried = !!was && was.rules && !was.done;
    const owed = noteAccess.takeOwed(vaultID);
    const rules = owed || carried || noteAccess.resyncing(vaultID);
    const before = rules ? [...(carried ? was.before : []), ...prev.map((n) => n.id)] : [];
    was?.stop.abort();
    const round: MissingRound = (this.missing = { stop: new AbortController(), left: new Set(), rules, before, done: false });
    let asker: Promise<Ask> | null = null;
    const ask = async (id: string): Promise<NoteAnswer> => {
      asker ??= import('./note-loss.ts').then((m) => m.askOnce((n, signal) => m.readNote(() => api.getNote(vaultID, n, signal)), round.stop.signal));
      return asker.then((f) => f(id), () => ({ access: 'unknown' }));
    };
    const join = (found: Array<NoteSummary | undefined>): void => {
      if (this.missing !== round) return;
      const have = new Set(this.list.map((n) => n.id));
      const back = found.filter((n): n is NoteSummary => !!n && typeof n.path === 'string' && !have.has(n.id) && !round.left.has(n.id));
      if (!back.length) return;
      this.list = mergeByID([...back, ...this.list]);
      for (const n of back) this.unserved.delete(n.id);
      kinds.learnList(vaultID, back);
      rememberNoteCount(vaultID, this.list.length);
      void this.offlineHooks?.saveNotesCache(vaultID, this.list).catch(() => {});
    };
    const have = new Set(all.map((n) => n.id));
    const rows = prev.filter((n) => !have.has(n.id) && n.id !== open).slice(0, MAX_MISSING);
    const first = open ? ask(open).then((a) => this.settleOpen(vaultID, open, a, prev, round)) : null;
    const settled = (ids: string[]): void => {
      if (this.missing !== round || noteAccess.resyncing(vaultID)) return;
      const now = this.list.map((n) => n.id);
      if (this.onOwedRules) void this.onOwedRules(vaultID, ids, now);
      else noteAccess.settle(vaultID, ids, now);
    };
    let ruled = false;
    void this.offlineHooks
      ?.onFullList(vaultID, all, { ask, rules, at, since, ruled: () => (ruled = true), was: (id) => prev.find((n) => n.id === id) })
      .then(async (live) => {
        join(live ?? []);
        // Under a rule only the device remembered: what named the notes goes too.
        if (!ruled || rules) return;
        join(await Promise.all(asks));
        await first;
        settled(prev.map((n) => n.id));
      })
      .catch(() => {});
    const asks = rows.map(async (n) => (await ask(n.id)).note);
    const found = await Promise.all(asks);
    await first;
    join(found);
    round.done = true;
    if (rules) settled(before);
  }

  private settleOpen(vaultID: string, id: string, a: NoteAnswer, prev: readonly NoteSummary[], round: MissingRound): void {
    if (this.missing !== round) return;
    if (a.note && typeof a.note.path === 'string') {
      const note = a.note;
      this.unserved.delete(id);
      // The feed may have brought a newer row while we asked.
      if (this.list.some((n) => n.id === id)) this.list = this.list.map((n) => (n.id === id ? mergeByID([n, note])[0] : n));
      else if (!round.left.has(id)) this.list = [note, ...this.list];
      void this.offlineHooks?.saveNotesCache(vaultID, this.list).catch(() => {});
      void this.refreshContent(id);
      return;
    }
    if (a.access === 'unknown' && !round.rules) return;
    this.list = this.list.filter((n) => n.id !== id);
    // Closed, unless it still holds unsent edits.
    if (this.selectedID === id && !this.selectedGone(vaultID, id, prev, round.rules)) this.closeSelected();
  }

  /** The server refuses the note and nothing says why: it is not shown, from
   *  any copy of this device. A new list says whether it is there. */
  withhold(vaultID: string, id: string, notice: string): void {
    if (vaultID !== this.vaultID) return;
    if (this.selectedID === id) {
      this.contentSeq++;
      this.abortContent();
      this.content = null;
      this.contentStale = false;
      this.loadingContent = false;
      this.contentError = notice;
    }
    if (!this.list.some((n) => n.id === id)) return;
    this.list = this.list.filter((n) => n.id !== id);
    void this.offlineHooks?.saveNotesCache(vaultID, this.list).catch(() => {});
    void this.refresh();
  }

  private closeSelected(): void {
    this.contentSeq++;
    this.abortContent();
    this.selectedID = null;
    this.content = null;
    this.loadingContent = false;
  }

  /**
   * Every note of the vault (no 200 cap): offset pages of PAGE_SIZE,
   * the first alone, then PAGE_CONCURRENCY at a time until a short
   * page. A note that moved between pages while paging (the server
   * orders by updated_at) is one row: the newest copy wins.
   * On an initial load (empty list) the first page is published right
   * away so the browser is usable while the rest streams in.
   */
  private async fetchAll(vaultID: string, signal: AbortSignal, current: () => boolean): Promise<NoteSummary[]> {
    const first = await api.listNotes(vaultID, { limit: PAGE_SIZE, offset: 0, signal });
    const out: NoteSummary[] = mergeByID(first.notes);
    if (first.notes.length < PAGE_SIZE) return out;
    if (current() && this.list.length === 0) {
      this.list = out.slice();
      this.loadingMore = true;
    }
    let page = 1;
    let done = false;
    while (!done && page < MAX_PAGES) {
      const wave = [];
      for (let i = 0; i < PAGE_CONCURRENCY && page < MAX_PAGES; i++, page++) {
        wave.push(api.listNotes(vaultID, { limit: PAGE_SIZE, offset: page * PAGE_SIZE, signal }));
      }
      const results = await Promise.all(wave);
      if (!current()) return out;
      for (const r of results) {
        if (done) break;
        out.push(...r.notes);
        if (r.notes.length < PAGE_SIZE) done = true;
      }
    }
    return mergeByID(out);
  }

  /** Select a note and load its body. `seed` (a body already cached,
   *  e.g. by the floating explorer's preview) paints at once; the
   *  server copy replaces it when it arrives. */
  async select(id: string | null, seed?: NoteContent | null): Promise<void> {
    if (this.selectedID === id) return;
    const vaultID = this.vaultID;
    const seq = ++this.contentSeq;
    this.abortContent();
    this.selectedID = id;
    this.content = null;
    this.contentError = null;
    this.contentStale = false;
    if (id == null || vaultID == null) {
      this.loadingContent = false;
      return;
    }
    const ctrl = new AbortController();
    this.contentAbort = ctrl;
    const seeded = !!seed && seed.id === id && seed.vault_id === vaultID;
    if (seeded) this.content = seed!;
    this.loadingContent = !seeded;
    try {
      const version = this.versionOf(id);
      const content = await api.getNoteContent(vaultID, id, ctrl.signal);
      if (seq !== this.contentSeq || vaultID !== this.vaultID) return;
      this.content = content;
      this.contentVersion = version;
      // The feed announced a change while this fetch was in flight.
      if (this.versionOf(id) !== version) queueMicrotask(() => void this.refreshContent(id));
    } catch (e) {
      if (seq !== this.contentSeq || vaultID !== this.vaultID || isAbort(e)) return;
      // A seeded body stays on screen when the refresh fails.
      if (seeded && isNetworkError(e)) return;
      if (isNetworkError(e)) {
        // Offline: the note's persisted replica (if any) is the best
        // local copy. Read-only preview here; editing restores the
        // replica into a live session.
        const text = await this.offlineHooks?.replicaText(vaultID, id).catch(() => null);
        if (seq !== this.contentSeq || vaultID !== this.vaultID) return;
        if (text != null) {
          const meta = this.list.find((n) => n.id === id);
          this.content = { id, vault_id: vaultID, path: meta?.path ?? `${id}.md`, frontmatter: {}, body: text };
          this.contentStale = true;
          return;
        }
        this.contentError = t.note.offlineNoCopy;
        return;
      }
      this.contentError = describeError(e);
    } finally {
      if (seq === this.contentSeq) {
        this.loadingContent = false;
        this.contentAbort = null;
      }
    }
  }

  // ---- mutations (slice 4.3) ---------------------------------------------

  /** Create a new note in the current vault, refresh the list, and
   * select the new note. Returns the created summary on success.
   * Server-side conflicts (duplicate-after-slugify) bubble up via
   * the standard ApiError. */
  /** `beforeSelect` runs with the created note before it opens (e.g. to
   *  open a new canvas in Edit). */
  async create(input: api.CreateNoteInput, beforeSelect?: (created: NoteSummary, vaultID: string) => void): Promise<NoteSummary | null> {
    const vaultID = this.vaultID;
    if (vaultID == null) return null;
    const epoch = this.vaultEpoch;
    const created = await api.createNote(vaultID, input);
    if (epoch !== this.vaultEpoch) return created; // user left the vault
    // Optimistically prepend; refresh anyway to pick up server-side
    // mutations (slug suffixing on title collision, etc).
    this.list = [created, ...this.list.filter((n) => n.id !== created.id)];
    void this.refresh();
    beforeSelect?.(created, vaultID);
    await this.select(created.id);
    return created;
  }

  /** PATCH the focused note. Pass any subset of {title, body, tags,
   * path}. Updates the list entry in place + refreshes content. */
  async update(input: api.UpdateNoteInput): Promise<NoteSummary | null> {
    const vaultID = this.vaultID;
    const id = this.selectedID;
    if (vaultID == null || id == null) return null;
    const epoch = this.vaultEpoch;
    const updated = await api.updateNote(vaultID, id, input);
    if (epoch !== this.vaultEpoch) return updated;
    this.list = this.list.map((n) => (n.id === updated.id ? updated : n));
    // Re-fetch content so the preview reflects the new body / FS-
    // round-tripped frontmatter — but only if the user is still on
    // that note, and only if no newer content fetch supersedes ours.
    if (
      (input.body != null || input.title != null || input.tags != null) &&
      this.selectedID === updated.id
    ) {
      const seq = ++this.contentSeq;
      this.abortContent();
      const ctrl = new AbortController();
      this.contentAbort = ctrl;
      try {
        const content = await api.getNoteContent(vaultID, updated.id, ctrl.signal);
        if (seq === this.contentSeq && epoch === this.vaultEpoch && this.selectedID === updated.id) {
          this.content = content;
          this.contentVersion = updated.updated_at ?? null;
        }
      } catch (e) {
        if (!isAbort(e)) throw e;
      } finally {
        if (seq === this.contentSeq) this.contentAbort = null;
      }
    }
    return updated;
  }

  /** PATCH metadata (title/path) of ANY note of the open vault — the
   *  explorer's rename/move works on the row under the cursor, which is
   *  not necessarily the selected note. Never touches the body. */
  async patch(id: string, input: { title?: string; path?: string }): Promise<NoteSummary | null> {
    const vaultID = this.vaultID;
    if (vaultID == null) return null;
    const epoch = this.vaultEpoch;
    const updated = await api.updateNote(vaultID, id, input);
    if (epoch !== this.vaultEpoch) return updated;
    this.list = this.list.map((n) => (n.id === updated.id ? updated : n));
    if (this.content && this.content.id === updated.id) this.content = { ...this.content, path: updated.path };
    return updated;
  }

  /** DELETE the focused note. Clears selection on success. */
  async deleteSelected(): Promise<void> {
    const vaultID = this.vaultID;
    const id = this.selectedID;
    if (vaultID == null || id == null) return;
    const epoch = this.vaultEpoch;
    await api.deleteNote(vaultID, id);
    if (epoch !== this.vaultEpoch) return;
    this.list = this.list.filter((n) => n.id !== id);
    this.missing?.left.add(id);
    if (this.selectedID === id) this.closeSelected();
  }

  /** Reflect a body we already know (e.g. the final collaborative text
   *  when leaving the editor) in the preview without a round trip. The
   *  server mirrors the CRDT to disk with a debounce, so an immediate
   *  /content fetch could still return the previous body. */
  applyLocalBody(id: string, body: string): void {
    if (this.selectedID !== id || this.content == null || this.content.id !== id) return;
    // Supersede any in-flight content fetch that predates this body.
    this.contentSeq++;
    this.abortContent();
    this.loadingContent = false;
    this.content = { ...this.content, body };
  }

  /** Apply an incremental `changes` page (SPEC-LIVROS §3.5) to the
   *  list cache of the open vault. Idempotent: re-applying the same
   *  page is a no-op. Ignored when another vault is open. Returns false
   *  when ignored. */
  applyChanges(
    vaultID: string,
    changed: NoteSummary[],
    deleted: Array<{ id: string }>,
  ): boolean {
    if (vaultID !== this.vaultID) return false;
    const gone = new Set(reallyGone(changed, deleted).map((d) => d.id));
    for (const id of gone) this.missing?.left.add(id);
    for (const n of changed) this.unserved.delete(n.id);
    const prevList = this.list;
    const upd = new Map(changed.map((n) => [n.id, n]));
    const sel = this.selectedID ? upd.get(this.selectedID) : undefined;
    let list = this.list.filter((n) => !gone.has(n.id)).map((n) => upd.get(n.id) ?? n);
    const known = new Set(list.map((n) => n.id));
    const fresh = mergeByID(changed).filter((n) => !known.has(n.id) && !gone.has(n.id));
    if (fresh.length) list = [...fresh, ...list];
    this.list = list;
    kinds.learnList(vaultID, changed);
    void this.offlineHooks?.saveNotesCache(vaultID, list).catch(() => {});
    if (this.selectedID && gone.has(this.selectedID) && !this.selectedGone(vaultID, this.selectedID, prevList, noteAccess.resyncing(vaultID))) {
      this.closeSelected();
    } else if (sel && !gone.has(sel.id)) {
      void this.refreshContent(sel.id);
    }
    return true;
  }

  /** The open note `id` is gone from the list: ask the shell whether it
   *  stays open (true) or closes (false). */
  private selectedGone(vaultID: string, id: string, prev: readonly NoteSummary[], rules: boolean): boolean {
    try {
      return this.onSelectedGone?.(vaultID, id, prev.find((n) => n.id === id) ?? null, rules) ?? false;
    } catch {
      return false;
    }
  }

  /** The list's `updated_at` for a note of the open vault. */
  private versionOf(id: string): string | null {
    return this.list.find((n) => n.id === id)?.updated_at ?? null;
  }

  /** True when `content` is the note's body as of its list entry (not
   *  behind a change the feed already announced). */
  contentCurrent(vaultID: string, id: string): boolean {
    return (
      this.vaultID === vaultID &&
      this.content?.id === id &&
      !this.contentStale &&
      this.contentVersion === this.versionOf(id)
    );
  }

  /**
   * Bring the selected note's body up to date after the feed announced a
   * change (another client, the CLI, an agent). The reader re-renders
   * from `content`; it used to keep the body of the first load until the
   * note was reopened. The old body stays on screen until the new one
   * arrives (no skeleton flash). A live session in this tab is read
   * directly; otherwise /content (the server serves the live doc).
   */
  async refreshContent(id: string): Promise<void> {
    const vaultID = this.vaultID;
    if (vaultID == null || this.selectedID !== id || this.content?.id !== id) return;
    const version = this.versionOf(id);
    if (version != null && version === this.contentVersion) return;
    const live = this.liveBody?.(vaultID, id) ?? null;
    if (live != null) {
      if (live !== this.content.body) this.applyLocalBody(id, live);
      this.contentVersion = version;
      return;
    }
    // A fetch in flight re-checks the version when it lands.
    if (this.contentAbort) return;
    const seq = ++this.contentSeq;
    const ctrl = new AbortController();
    this.contentAbort = ctrl;
    try {
      const content = await api.getNoteContent(vaultID, id, ctrl.signal);
      if (seq !== this.contentSeq || vaultID !== this.vaultID || this.selectedID !== id) return;
      this.content = content;
      this.contentStale = false;
      this.contentVersion = version;
      if (this.versionOf(id) !== version) queueMicrotask(() => void this.refreshContent(id));
    } catch {
      // Keep the body on screen; the next feed event retries.
    } finally {
      if (seq === this.contentSeq) this.contentAbort = null;
    }
  }

  private abortList(): void {
    this.listAbort?.abort();
    this.listAbort = null;
  }

  private abortContent(): void {
    this.contentAbort?.abort();
    this.contentAbort = null;
  }
}

function isAbort(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

function describeError(err: unknown): string {
  return errorMessage(err);
}

export const notes = new NotesStore();
