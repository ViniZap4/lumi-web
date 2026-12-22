// Sync coordinator (SPEC-LIVROS §3.3, §4; web / W3).
//
// Owns one FeedConnection per account and turns feed events into book
// state: heads, cursors, catch-up via GET /changes, access changes,
// revocations and session loss. Also collects REST health per account
// and the active editor session, and exposes `statusOf(book)` — the
// pure `bookStatus` reducer over those inputs.
//
// Isolation rule: every piece of state is keyed by account key or by
// book; an event from account A is only applied to books BOUND to A.
// Events for a vault_id reached through another account (an
// alternate, §2.4.4) are ignored.
//
// Degradation: when an account's server has no feed (`disabled`),
// books on it show "Offline — feed indisponível neste servidor", the
// open book's note list is refreshed every POLL_MS while the tab is
// visible, and "Tentar agora" refreshes on demand. The feed re-probes
// /api/info every few minutes and switches over by itself once the
// server gains the endpoint.

import { dropOtherTraces } from './account-traces.ts';
import { noteAccess } from './note-access.svelte.ts';
import { conversations } from './home/conversations.svelte.ts';
import { filesChanged } from './attachments/host.ts';
import { untrack } from 'svelte';
import { remoteActivity } from './remote-activity.svelte.ts';
import { aiShell } from './ai-shell.svelte.ts';
import { forgetPropSources } from './props/sources.ts';
import { FeedConnection, changesCursor, changedFilePaths, type FeedEvent, type FeedState, type FeedStateInfo } from './feed.ts';
import {
  bookStatus,
  type BookStatus,
  type CatchUpInput,
  type EditorInput,
  type RestHealthInput,
} from './bookstatus.ts';
import { ACCOUNT_LEFT_KEY, accounts as defaultAccounts, type AccountRegistry } from './accounts.svelte.ts';
import { books as defaultBooks, type BooksStore } from './books.svelte.ts';
import { notes as defaultNotes } from './notes.svelte.ts';
import { reallyGone } from './note-merge.ts';
import type { Book } from './books-model.ts';
import type { RestOutcome } from './api.ts';
import { ApiError } from './types.ts';
import type { EditorSession } from './editor-session.svelte.ts';
import { offline as defaultOffline, type OfflineCoordinator } from './offline.svelte.ts';
import t from './i18n/catalog/sync.ts';
import { fmt } from './i18n/core.svelte.ts';

export const POLL_MS = 60_000;
const MAX_ERRORS = 5;

export interface FeedView {
  state: FeedState;
  reason: string | null;
  since: number;
}

export interface BookError {
  at: number;
  message: string;
}

interface NotesLike {
  /** The list is the last known one, or none came. */
  stale?: boolean;
  listError?: string | null;
  vaultID: string | null;
  /** The open book's notes (a folder resync compares before / after). */
  list?: readonly { id: string }[];
  /** Those of them the server gave (not from this device's cache, nor kept
   *  because one is open). */
  served?(): string[];
  /** Ends when no list is loading and the notes the last one left out were
   *  asked for. */
  idle?(): Promise<void>;
  onOwedRules?: ((vaultID: string, before: string[], now: string[]) => unknown) | null;
  refresh(): Promise<void>;
  applyChanges(vaultID: string, changed: any[], deleted: Array<{ id: string }>): boolean;
}

export interface SyncDeps {
  accounts?: AccountRegistry;
  books?: BooksStore;
  notes?: NotesLike;
  fetch?: typeof fetch;
  feedFactory?: (opts: ConstructorParameters<typeof FeedConnection>[0]) => FeedConnection;
  offline?: OfflineCoordinator;
  now?: () => number;
  /** Disable timers/window listeners (tests). */
  headless?: boolean;
}

const idleCatchUp = (): CatchUpInput => ({ state: 'idle', failures: 0, reason: null, cursor: 0, head: 0 });

export class SyncCoordinator {
  feeds = $state<Record<string, FeedView>>({});
  health = $state<Record<string, RestHealthInput>>({});
  catchUp = $state<Record<string, CatchUpInput>>({});
  errors = $state<Record<string, BookError[]>>({});
  lastSyncedAt = $state<Record<string, number>>({});
  /** Active editor session (only one at a time on the web). */
  editor = $state<{ vaultID: string; session: EditorSession } | null>(null);

  private conns = new Map<string, FeedConnection>();
  private running = new Set<string>(); // book ids with a catch-up in flight
  private accounts: AccountRegistry;
  private books: BooksStore;
  private notes: NotesLike;
  private offline: OfflineCoordinator;
  private deps: SyncDeps;
  private now: () => number;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private stopEffects: (() => void) | null = null;
  private onOnline = () => this.retryAll();
  /** Another tab signed the account out: the same as the server's
   *  `session.ended`, which needs the feed. A session of this tab's own
   *  ends on the server too. */
  private onLeft = (e: StorageEvent) => {
    if (e.key === ACCOUNT_LEFT_KEY && e.newValue) this.leave(e.newValue);
  };
  private leave(k: string): void {
    if (!this.accounts.get(k)) return;
    if (this.accounts.hasToken(k)) void this.accounts.client(k).logout().catch(() => {});
    this.accounts.left(k, t.reason.signedOutElsewhere);
    void this.endSession(k, t.reason.signedOutElsewhere);
  }
  /** A frozen tab hears no `storage` event: awake, it looks for itself. */
  private onAwake = () => {
    if (document.visibilityState !== 'hidden') void this.accounts.gone().then((ks) => ks.forEach((k) => this.leave(k)));
  };
  private onOffline = () => {
    for (const a of this.accounts.list) this.setHealth(a.key, 'network', undefined, t.reason.browserOffline);
  };

  constructor(deps: SyncDeps = {}) {
    this.deps = deps;
    this.accounts = deps.accounts ?? defaultAccounts;
    this.books = deps.books ?? defaultBooks;
    this.notes = deps.notes ?? defaultNotes;
    this.offline = deps.offline ?? defaultOffline;
    this.now = deps.now ?? Date.now;
  }

  // ---- lifecycle -------------------------------------------------------------

  start(): void {
    this.books.onReconciled = () => this.sendWaiting();
    this.notes.onOwedRules = this.onOwedRules;
    this.offline.cursorOf = (v) => untrack(() => {
      const b = this.books.bookForVault(v);
      return b ? this.cu(b.id).cursor : 0;
    });
    this.accounts.setHooks({
      onAdded: (k) => {
        const a = this.accounts.get(k);
        if (a) dropOtherTraces(k, a.remember);
        if (a?.user_id) this.offline.allowAccount(a);
        this.restartFeed(k);
      },
      onNeedsLogin: (k) => this.stopFeed(k, 'auth_dead', t.reason.needsLogin),
      onRemoved: (k, acct) => {
        this.stopFeed(k);
        this.forgetAccount(k);
        for (const b of this.books.list) if (this.books.accountKeyOf(b) === k) noteAccess.forget(b.vault_id);
        this.books.removeAccount(k);
        forgetPropSources();
        // LGPD: the account's replicas, caches and conflict copies leave
        // the device with it (the sign-out UI offered the export first).
        if (acct?.user_id) void this.offline.wipeAccount(acct, 'signed_out');
      },
      onOutcome: (k, o, e) => this.setHealth(k, o, e),
    });
    for (const a of this.accounts.list) {
      if (a.status === 'ok') this.restartFeed(a.key);
      else this.setFeed(a.key, 'auth_dead', { reason: a.statusReason ?? t.reason.needsLogin });
    }
    if (this.deps.headless) return;
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onOnline);
      window.addEventListener('offline', this.onOffline);
      window.addEventListener('storage', this.onLeft);
      window.addEventListener('pageshow', this.onAwake);
      document.addEventListener('visibilitychange', this.onAwake);
    }
    this.pollTimer = setInterval(() => this.pollTick(), POLL_MS);
    // last_synced_at = last time a book reached "Atualizado" (§4.2).
    this.stopEffects = $effect.root(() => {
      $effect(() => {
        const ups: string[] = [];
        for (const b of this.books.list) if (this.statusOf(b).state === 'up_to_date') ups.push(b.id);
        untrack(() => {
          const t = this.now();
          const next = { ...this.lastSyncedAt };
          for (const id of ups) next[id] = t;
          if (ups.length) this.lastSyncedAt = next;
        });
      });
    });
  }

  stop(): void {
    for (const k of [...this.conns.keys()]) this.stopFeed(k);
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    this.stopEffects?.();
    this.stopEffects = null;
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onOnline);
      window.removeEventListener('offline', this.onOffline);
      window.removeEventListener('storage', this.onLeft);
      window.removeEventListener('pageshow', this.onAwake);
      document.removeEventListener('visibilitychange', this.onAwake);
    }
  }

  /** Nothing read with this session stays here; the unsent text is offered. */
  private async endSession(key: string, reason: string): Promise<void> {
    const acct = this.accounts.get(key);
    this.accounts.markNeedsLogin(key, reason);
    this.books.endAccount(key);
    forgetPropSources();
    if (acct?.user_id) await this.offline.wipeAccount(acct, 'session_ended');
  }

  restartFeed(key: string): void {
    this.stopFeed(key);
    const a = this.accounts.get(key);
    if (!a || a.status !== 'ok') return;
    const opts = {
      serverUrl: a.server_url,
      getToken: () => this.accounts.tokenFor(key),
      onState: (s: FeedState, info: FeedStateInfo) => this.onFeedState(key, s, info),
      onEvent: (ev: FeedEvent) => void this.onEvent(key, ev),
      fetch: this.deps.fetch,
    };
    const conn = this.deps.feedFactory ? this.deps.feedFactory(opts) : new FeedConnection(opts);
    this.conns.set(key, conn);
    this.setFeed(key, 'connecting', {});
    conn.start();
  }

  stopFeed(key: string, state?: FeedState, reason?: string): void {
    const c = this.conns.get(key);
    if (c) c.stop();
    this.conns.delete(key);
    if (state) this.setFeed(key, state, { reason });
  }

  /** "Tentar agora": reconnect feeds and re-run REST for the open book. */
  retryAll(): void {
    for (const a of this.accounts.list) {
      if (a.status !== 'ok') continue;
      const c = this.conns.get(a.key);
      if (c) c.retryNow();
      else this.restartFeed(a.key);
    }
    void this.books.refreshAll();
    if (this.notes.vaultID) void this.notes.refresh();
  }

  retryBook(book: Book): void {
    const key = this.books.accountKeyOf(book);
    this.catchUp = { ...this.catchUp, [book.id]: { ...this.cu(book.id), state: 'idle', failures: 0, reason: null } };
    this.health = { ...this.health, [key]: { last: null, nonTransientFailures: 0, reason: null } };
    const c = this.conns.get(key);
    if (c) c.retryNow();
    else this.restartFeed(key);
    void this.books.refreshAccount(key);
    if (this.notes.vaultID === book.vault_id) void this.notes.refresh();
  }

  setEditor(vaultID: string, session: EditorSession | null): void {
    if (session) this.editor = { vaultID, session };
    else if (this.editor?.vaultID === vaultID || this.editor?.session.isDestroyed) this.editor = null;
  }

  // ---- derived ---------------------------------------------------------------

  feedOf(key: string): FeedView | null {
    return this.feeds[key] ?? null;
  }

  statusOf(book: Book): BookStatus {
    const key = this.books.accountKeyOf(book);
    const acct = this.accounts.get(key);
    const feed = this.feeds[key];
    const accountFeed =
      !acct || acct.status !== 'ok' ? null : { state: feed?.state ?? ('connecting' as FeedState) };
    return bookStatus(
      {
        kind: 'bound',
        vault_id: book.vault_id ?? null,
        can_edit: this.books.canEdit[book.vault_id] ?? true,
        revoked: this.books.revoked[book.id] ?? null,
      },
      accountFeed,
      this.cu(book.id),
      this.editorInput(book.vault_id),
      this.health[key] ?? { last: null, nonTransientFailures: 0, reason: null },
    );
  }

  editorInput(vaultID: string): EditorInput {
    const e = this.editor;
    const open = e && e.vaultID === vaultID && !e.session.isDestroyed ? e.session : null;
    // Persisted replicas of OTHER notes of this book with unsent edits
    // also make the book "pendente"; the open note is represented by
    // its live session (a live, streaming editor is not pending).
    const others = this.offline.pendingNotes(vaultID, open?.noteID ?? null).length > 0;
    if (!open) return { state: 'closed', pending: others };
    return { state: open.protocolState, pending: open.pending || others };
  }

  /** Notes of the book with unsent edits (popover detail). */
  pendingCount(book: Book): number {
    const open = this.editor?.vaultID === book.vault_id && !this.editor.session.isDestroyed ? this.editor.session : null;
    return this.offline.pendingNotes(book.vault_id, open?.noteID ?? null).length + (open?.pending ? 1 : 0);
  }

  /** The browser or the account's REST says the network is down:
   *  structural edits (create/rename/delete) are disabled. */
  isOffline(book: Book | null): boolean {
    return book ? this.isAccountOffline(this.books.accountKeyOf(book)) : !this.offline.browserOnline;
  }

  isAccountOffline(key: string): boolean {
    return !this.offline.browserOnline || this.health[key]?.last === 'network';
  }

  private cu(bookID: string): CatchUpInput {
    return this.catchUp[bookID] ?? idleCatchUp();
  }

  // ---- state updates ---------------------------------------------------------

  private setFeed(key: string, state: FeedState, info: FeedStateInfo): void {
    const prev = this.feeds[key];
    this.feeds = {
      ...this.feeds,
      [key]: { state, reason: info.reason ?? null, since: prev?.state === state ? prev.since : this.now() },
    };
  }

  private onFeedState(key: string, s: FeedState, info: FeedStateInfo): void {
    this.setFeed(key, s, info);
    if (s === 'auth_dead') this.accounts.markNeedsLogin(key, info.reason ?? t.reason.sessionEnded);
  }

  private setHealth(key: string, o: RestOutcome, err?: ApiError, reason?: string): void {
    const prev = this.health[key] ?? { last: null, nonTransientFailures: 0, reason: null };
    const nonTransient = o === 'server' || o === 'parse';
    const next: RestHealthInput = {
      last: o,
      nonTransientFailures: nonTransient ? prev.nonTransientFailures + 1 : o === 'ok' ? 0 : prev.nonTransientFailures,
      reason: o === 'ok' ? null : (reason ?? err?.detail ?? err?.code ?? prev.reason ?? null),
    };
    if (prev.last === next.last && prev.nonTransientFailures === next.nonTransientFailures) return;
    this.health = { ...this.health, [key]: next };
    if (o === 'ok') this.sendWaiting();
    if (o !== 'ok') {
      const b = this.books.active;
      if (b && this.books.accountKeyOf(b) === key) this.logError(b.id, next.reason ?? o);
    }
  }

  /** Comments that wait go when a server answers again, when the books are
   *  listed (an account may answer before that) and on each poll tick (a
   *  429 is an answer too). */
  private sendWaiting(): void {
    if (this.offline.browserOnline) for (const a of this.accounts.list) if (a.status === 'ok' && a.user_id) this.offline.sendWaiting(a);
  }

  private logError(bookID: string, message: string): void {
    const list = [...(this.errors[bookID] ?? []), { at: this.now(), message }].slice(-MAX_ERRORS);
    this.errors = { ...this.errors, [bookID]: list };
  }

  private forgetAccount(key: string): void {
    const f = { ...this.feeds };
    delete f[key];
    this.feeds = f;
    const h = { ...this.health };
    delete h[key];
    this.health = h;
  }

  /** Book bound to THIS account for `vaultID`, else null. */
  private boundBook(key: string, vaultID: string): Book | null {
    const b = this.books.bookForVault(vaultID);
    return b && this.books.accountKeyOf(b) === key ? b : null;
  }

  // ---- events ----------------------------------------------------------------

  async onEvent(key: string, ev: FeedEvent): Promise<void> {
    switch (ev.type) {
      case 'hello': {
        const listed = new Set(ev.vaults.map((v) => v.vault_id));
        let unknown = false;
        for (const v of ev.vaults) {
          const b = this.boundBook(key, v.vault_id);
          if (!b) {
            if (!this.books.bookForVault(v.vault_id)) unknown = true;
            continue; // alternate: ignore
          }
          this.books.setCanEdit(v.vault_id, v.can_edit, v.role);
          this.books.clearRevoked(v.vault_id);
          this.setHead(b, v.seq);
        }
        // A book bound to this account missing from hello = revoked.
        for (const b of this.books.list) {
          if (this.books.accountKeyOf(b) === key && !listed.has(b.vault_id)) {
            this.books.markRevoked(b.vault_id, key, 'removed');
          }
        }
        aiShell.onHello(key);
        if (unknown) await this.books.refreshAccount(key);
        await Promise.all(
          this.books.list.filter((b) => this.books.accountKeyOf(b) === key).map((b) => this.maybeCatchUp(b)),
        );
        return;
      }
      case 'vault.head': {
        const b = this.boundBook(key, ev.vault_id);
        if (!b) return;
        // The head moved past what we know: a change from elsewhere.
        if (ev.seq > this.cu(b.id).head) remoteActivity.bump(b.vault_id);
        this.setHead(b, ev.seq);
        await this.maybeCatchUp(b);
        return;
      }
      case 'vault.access': {
        const b = this.boundBook(key, ev.vault_id);
        if (b) {
          this.books.setCanEdit(ev.vault_id, ev.can_edit, ev.role, ev.access);
          this.books.clearRevoked(ev.vault_id);
        } else if (!this.books.bookForVault(ev.vault_id)) {
          await this.books.refreshAccount(key, true);
        }
        return;
      }
      case 'vault.updated': {
        const b = this.boundBook(key, ev.vault_id);
        if (!b) return;
        // The book settings changed: the property schema is read again.
        if (ev.fields.includes('settings')) forgetPropSources(ev.vault_id);
        // Folder rules changed (SPEC-ENTERPRISE §8.8): resync the list as
        // for a 410; the full list drops every replica no longer visible.
        if (ev.fields.includes('folders')) {
          // Storage that fails must not stop the list from being read again.
          await this.offline.onFoldersChanged(ev.vault_id).catch((e) => console.warn('offline: folder rules', e));
          // The lock on folder rows follows the new rules (lazy chunk).
          const client = this.accounts.client(key);
          const fr = import('./folder-rules.ts');
          void fr.then((m) => m.loadFolderRules(client, ev.vault_id)).catch(() => {});
          if (this.notes.vaultID === ev.vault_id) {
            // A note that leaves the list now was hidden by a rule: panes
            // showing it say "sem acesso" (never a title, never a copy).
            const before = (this.notes.list ?? []).map((n) => n.id);
            const cursor = this.cu(b.id).cursor;
            const end = noteAccess.beginResync(ev.vault_id);
            try {
              await this.fullReload(b, this.cu(b.id).head);
              // Another refresh may have replaced ours: wait for the last.
              await this.notes.idle?.();
            } finally {
              end();
            }
            // Left meanwhile: the round was cut, so the book is listed as
            // one that is not open.
            const now = this.notes.vaultID === ev.vault_id
              ? (this.notes.list ?? []).map((n) => n.id)
              : await this.dropHiddenReplicas(key, ev.vault_id);
            if (now && this.boundBook(key, ev.vault_id)) {
              await fr.then((m) => m.afterResync(client, key, ev.vault_id, before, now, cursor)).catch(() => noteAccess.settle(ev.vault_id, before, now));
            }
          } else {
            filesChanged(ev.vault_id);
            await this.dropHiddenReplicas(key, ev.vault_id);
          }
        }
        try {
          const v = await this.accounts.client(key).getVault(ev.vault_id);
          if (this.boundBook(key, ev.vault_id)) this.books.applyVaultUpdate(ev.vault_id, v);
          if (ev.fields.includes('ai_policy')) void aiShell.checkPolicy(ev.vault_id, this.accounts.client(key), true);
          if (ev.fields.includes('federation') && v.federation?.status === 'severed') {
            this.books.pushBanner({
              kind: 'severed',
              vault_id: ev.vault_id,
              text: fmt(t.reason.severedBanner, { home: v.federation.home_url ?? t.reason.theHome }),
            });
          }
        } catch (e) {
          this.logError(b.id, `GET vault: ${e instanceof Error ? e.message : String(e)}`);
        }
        return;
      }
      case 'vault.revoked': {
        const b = this.boundBook(key, ev.vault_id);
        if (!b) return;
        this.books.markRevoked(ev.vault_id, key, ev.reason);
        forgetPropSources(ev.vault_id);
        noteAccess.forget(ev.vault_id);
        this.logError(b.id, fmt(t.reason.revoked, { reason: ev.reason }));
        const acct = this.accounts.get(key);
        if (acct?.user_id) await this.offline.wipeVault(acct, ev.vault_id, ev.reason);
        return;
      }
      case 'session.ended':
        return this.endSession(key, fmt(t.reason.sessionEndedWhy, { reason: ev.reason }));
      case 'reconnect':
        return; // handled by FeedConnection
      case 'ai.changeset':
        // SPEC-AI §7 (loads the AI chunk on first use). Same isolation
        // rule as every book event: only books bound to this account.
        if (this.boundBook(key, ev.vault_id)) aiShell.onFeed(key, ev);
        return;
      case 'ai.confirm':
        // Addressed to the token owner's own streams (any book).
        aiShell.onFeed(key, ev);
        return;
      case 'comment.added':
        // "Conversas" in Início (SPEC-QUADRO-VIVO §10.3): bound books only.
        if (this.boundBook(key, ev.vault_id)) conversations.onFeed(key, this.accounts.get(key)?.user_id, ev);
        return;
    }
  }

  private setHead(b: Book, seq: number): void {
    const cur = this.cu(b.id);
    if (seq === cur.head) return;
    this.catchUp = { ...this.catchUp, [b.id]: { ...cur, head: seq } };
  }

  /**
   * Bring the book's cursor up to its head. The web keeps a list cache
   * only for the OPEN book (notes store); for other books there is
   * nothing to update, so the cursor simply follows the head and the
   * full list is fetched when the book is opened.
   */
  async maybeCatchUp(b: Book): Promise<void> {
    const cur = this.cu(b.id);
    if (cur.head === cur.cursor || this.running.has(b.id)) return;
    const key = this.books.accountKeyOf(b);
    if (this.notes.vaultID !== b.vault_id) {
      // Not the open book: its cached file list (if any) may be stale.
      filesChanged(b.vault_id);
      this.catchUp = { ...this.catchUp, [b.id]: { ...cur, cursor: cur.head, state: 'idle', failures: 0, reason: null } };
      // A lower head: the server was restored. Its numbers mean less from
      // here on, for the notes of a closed book too (note-loss.ts `onSeen`).
      if (cur.head < cur.cursor) await this.listClosed(key, b.vault_id, false);
      return;
    }
    this.running.add(b.id);
    this.catchUp = { ...this.catchUp, [b.id]: { ...cur, state: 'running' } };
    let cursor = cur.cursor;
    try {
      const client = this.accounts.client(key);
      /** Served in this round: only these stop being withheld. */
      const served = new Set<string>();
      for (let page = 0; page < 100; page++) {
        const r = await client.getChanges(b.vault_id, cursor);
        if (!this.boundBook(key, b.vault_id)) return; // rebound meanwhile
        // Restored from a backup: its history ends before what we read.
        if (typeof r.head === 'number' && r.head < cursor) return await this.restored(b, r.head);
        this.notes.applyChanges(b.vault_id, r.notes ?? [], r.deleted ?? []);
        const gone = reallyGone(r.notes ?? [], r.deleted ?? []);
        for (const n of r.notes ?? []) served.add(n.id);
        for (const d of gone) served.delete(d.id);
        if (gone.length) {
          await this.offline.onNotesDeleted(b.vault_id, gone, cursor);
          if (!this.boundBook(key, b.vault_id)) return;
        }
        // Book files changed (attachments): refetch the list, reload those paths.
        const paths = changedFilePaths(r);
        if (paths.length) filesChanged(b.vault_id, paths);
        cursor = changesCursor(cursor, r);
        if (!r.more) break;
      }
      if (!this.boundBook(key, b.vault_id)) return;
      this.finishCatchUp(b.id, cursor);
      if (this.notes.vaultID === b.vault_id) void this.offline.onSeen(b.vault_id, this.servedIDs(), cursor, false, served).catch(() => {});
    } catch (e) {
      if (e instanceof ApiError && e.status === 410) {
        // resync_required: head first, then the full list (§3.5).
        const head = typeof e.body.head === 'number' ? e.body.head : this.cu(b.id).head;
        if (head < cursor) await this.restored(b, head);
        else await this.fullReload(b, head);
      } else if (e instanceof ApiError && (e.status === 404 || e.status === 405 || e.status === 501)) {
        // Server without /changes yet: full list is the fallback.
        await this.fullReload(b, this.cu(b.id).head);
      } else {
        const now = this.cu(b.id);
        const reason = e instanceof ApiError ? (e.detail ?? e.code) : e instanceof Error ? e.message : 'erro';
        this.catchUp = {
          ...this.catchUp,
          [b.id]: { ...now, state: 'failed', failures: now.failures + 1, reason: `changes: ${reason}` },
        };
        this.logError(b.id, `changes: ${reason}`);
      }
    } finally {
      this.running.delete(b.id);
    }
    // A head that moved during the catch-up triggers another round —
    // only if this round made progress (no tight loop on a stuck head).
    const after = this.cu(b.id);
    if (after.state === 'idle' && after.head > after.cursor && after.cursor > cur.cursor) {
      await this.maybeCatchUp(b);
    }
  }

  /** A book that is not open: list it once so replicas of notes that
   *  are no longer visible go now, not when it is next opened (§8.8). */
  private dropHiddenReplicas(key: string, vaultID: string): Promise<string[] | null> {
    return this.listClosed(key, vaultID, true);
  }

  /** `rules`: because the folder rules changed; else a restored server. */
  private async listClosed(key: string, vaultID: string, rules: boolean): Promise<string[] | null> {
    // Paid by this list. A rule change that comes meanwhile owes its own.
    const owed = noteAccess.takeOwed(vaultID);
    rules ||= owed;
    try {
      const client = this.accounts.client(key);
      const bound = this.boundBook(key, vaultID);
      const at = bound ? this.cu(bound.id).cursor : 0;
      const since = Date.now();
      const { listAll, askOnce, readNote } = await import('./note-loss.ts');
      const all = await listAll((offset) => client.listNotes(vaultID, { limit: 200, offset }));
      // Bound to another account meanwhile: this list says nothing of its replicas.
      if (!this.boundBook(key, vaultID)) {
        if (owed) noteAccess.owe(vaultID);
        return null;
      }
      const ask = askOnce((id, signal) => readNote(() => client.getNote(vaultID, id, signal)));
      const was = rules ? [] : ((await this.offline.loadNotesCache(vaultID).catch(() => null))?.list ?? []);
      if (!this.boundBook(key, vaultID)) {
        if (owed) noteAccess.owe(vaultID);
        return null;
      }
      const live = await this.offline.onFullList(vaultID, all, { ask, rules, at, since, was: (id) => was.find((n) => n.id === id) });
      const ids = [...all, ...live].map((n) => n.id);
      if (!rules) return ids;
      await (await import('./folder-rules.ts')).forgetRecentsOf(key, vaultID, ids);
      return ids;
    } catch {
      // Offline or refused: the next full list (book open) does it.
      if (rules) noteAccess.owe(vaultID);
      return null;
    }
  }

  /** The list of a resync had failed; a later one landed under the rule.
   *  When each note was last seen is not known: only what `/changes` says
   *  from here on makes one "deleted", never an older entry. */
  readonly onOwedRules = async (vaultID: string, before: string[], now: string[]): Promise<void> => {
    const b = this.books.bookForVault(vaultID);
    if (!b) return;
    const key = this.books.accountKeyOf(b);
    await import('./folder-rules.ts')
      .then((m) => m.afterResync(this.accounts.client(key), key, vaultID, before, now, this.cu(b.id).cursor))
      .catch(() => noteAccess.settle(vaultID, before, now));
  };

  private async fullReload(b: Book, head: number): Promise<void> {
    const key = this.books.accountKeyOf(b);
    await this.notes.refresh();
    if (this.boundBook(key, b.vault_id)) this.finishCatchUp(b.id, head);
  }

  /** The server went back in time: its change numbers count from `head`
   *  again. The book is listed whole; what is only on this device stays
   *  (note-loss.ts `onFullList`). */
  private async restored(b: Book, head: number): Promise<void> {
    this.catchUp = { ...this.catchUp, [b.id]: { ...this.cu(b.id), cursor: head, head, state: 'idle', failures: 0, reason: null } };
    filesChanged(b.vault_id);
    const key = this.books.accountKeyOf(b);
    await this.notes.refresh();
    // Only a list that came: `seen` at a higher change is what tells, at the
    // next one, that the server went back.
    if (this.notes.vaultID !== b.vault_id || !this.boundBook(key, b.vault_id) || this.notes.stale || this.notes.listError) return;
    // What it serves again is no longer withheld: `onFullList` said so.
    await this.offline.onSeen(b.vault_id, this.servedIDs(), head, true, []).catch(() => {});
  }

  private servedIDs(): string[] {
    return this.notes.served?.() ?? (this.notes.list ?? []).map((n) => n.id);
  }

  private finishCatchUp(bookID: string, cursor: number): void {
    const now = this.cu(bookID);
    this.catchUp = {
      ...this.catchUp,
      [bookID]: { ...now, cursor, head: Math.max(now.head, cursor), state: 'idle', failures: 0, reason: null },
    };
  }

  /** Book opened: the notes store just did (or will do) a full list. */
  onBookOpened(b: Book): void {
    const cur = this.cu(b.id);
    this.catchUp = { ...this.catchUp, [b.id]: { ...cur, cursor: cur.head, state: 'idle', failures: 0, reason: null } };
  }

  /** "Trocar servidor": seq is per server — cursor back to 0. */
  resetBook(bookID: string): void {
    this.catchUp = { ...this.catchUp, [bookID]: idleCatchUp() };
  }

  private pollTick(): void {
    this.sendWaiting();
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const b = this.books.active;
    if (!b || this.notes.vaultID !== b.vault_id) return;
    const f = this.feeds[this.books.accountKeyOf(b)];
    if (f?.state === 'disabled') void this.notes.refresh();
  }
}

export const sync = new SyncCoordinator();
