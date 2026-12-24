// Builds EditorSessions for a (vault, note) of the active books, with
// the offline replica wired in. Shared by the editor view and the
// background flusher. Eager module: the Yjs/editor chunk is only
// imported on demand (`loadEditorSession`).

import { accounts } from './accounts.svelte.ts';
import { books } from './books.svelte.ts';
import { offline } from './offline.svelte.ts';
import { tabText } from './tab-text.ts';
import { hasUnsaved, isSaving } from './unsaved.ts';
import { notes } from './notes.svelte.ts';
import { foreignNotes } from './foreign-notes.svelte.ts';
import { isAuthFailure, isNetworkError, ops as opsCall } from './api.ts';
import { ApiError } from './types.ts';
import { ORIGIN_OP } from './ops/origin.ts';
import type { TaskPlace } from './markdown.ts';
import type { StatusChange } from './task-status-edit.ts';
import { makeServerProbe } from './lineage.ts';
import { SERVER_LOCKED } from './fixed-server.ts';
import { serverLabel } from './serverurl.ts';
import { SessionPool } from './session-pool.ts';
import { scopeKey, type ConflictCopy, type ReplicaRecord } from './offline-store.ts';
import type {
  EditorSession,
  EditorSessionOptions,
  ServerProbe,
} from './editor-session.svelte.ts';
import type { SessionUser } from './types.ts';
import { fmt, locale } from './i18n/core.svelte.ts';
import te from './i18n/catalog/editorShell.ts';

type SessionCtor = typeof import('./editor-session.svelte.ts').EditorSession;

let ctorP: Promise<SessionCtor> | null = null;
export function loadEditorSession(): Promise<SessionCtor> {
  ctorP ??= import('./editor-session.svelte.ts').then((m) => m.EditorSession);
  return ctorP;
}

export interface SessionPlan {
  vaultID: string;
  noteID: string;
  token: string;
  user: SessionUser;
  options: EditorSessionOptions;
  /** The replica the session restores (null = fresh join). */
  initial: ReplicaRecord | null;
}

export interface PlanOpts {
  headless?: boolean;
  /** Read mode, whatever the role: never sends, keeps no replica. */
  read?: boolean;
  /** The room only (lib/presence-room.ts): no text, so no replica. */
  bare?: boolean;
  /** Send as this account, whatever the book is bound to now: its own stored
   *  edits after "Trocar servidor" (lib/offline.svelte.ts `strays`). */
  account?: string;
  onConflict?: (c: ConflictCopy) => void;
  onAuthFailure?: () => void;
}

/**
 * Everything needed to construct a session on the book's account.
 * Returns a user-facing error string when that is impossible.
 */
export async function planSession(vaultID: string, noteID: string, o: PlanOpts = {}): Promise<SessionPlan | string> {
  const book = books.bookForVault(vaultID);
  const bound = book ? books.accountKeyOf(book) : null;
  const key = o.account ?? bound;
  const acct = key ? accounts.get(key) : null;
  const user = key ? accounts.user(key) : null;
  if (!key || !acct || !user) return te.headless.noAccount;
  const token = accounts.tokenFor(key);
  if (!token) return fmt(te.headless.signIn, { server: SERVER_LOCKED ? '@' + acct.username : serverLabel(acct.server_url) });
  // Everything the session sends goes through THIS account for its whole life
  // (LUMI-363): a held session outlives a book, server or account switch, so
  // nothing here may look the binding up again.
  const client = accounts.client(key);
  // `key` is server + username: another person may sign in under the same one
  // later, so every use checks the user behind it.
  const mine = () => accounts.get(key)?.user_id === acct.user_id;
  const ownToken = () => (mine() ? accounts.tokenFor(key) : null);
  const own = async <T>(call: () => Promise<T>): Promise<T> => {
    if (!mine()) throw new ApiError(401, { error: 'unauthorized' });
    return call();
  };
  const scope = scopeKey(acct.server_url, acct.user_id);
  // Viewers and mirror books get a read-only live view (mode "read").
  // The book's role is its account's: another one's edits are the server's call.
  const other = key !== bound;
  const readOnly = !!o.read || (!other && books.isReadOnly(vaultID));

  const rkey = readOnly || o.bare ? null : { origin: acct.server_url, userID: acct.user_id, vaultID, noteID };
  const canRead = async () => (await import('./note-loss.ts')).readAccess(() => own(() => client.getNote(vaultID, noteID)));
  if (rkey) refused.delete(`${scope}|${vaultID}|${noteID}`); // this session says it again, if so
  let initial: ReplicaRecord | null = null;
  if (rkey && offline.store.available) {
    const usable = await offline.usable(rkey, canRead).catch(() => null);
    if (usable === false) return te.headless.withheld;
    try {
      initial = usable ? await offline.store.loadReplica(rkey) : null;
    } catch {
      initial = null;
    }
  }
  // The note's book's list (a cross-book pane's too, SPEC-PARTE2 §3.1):
  // its crdt_epoch gates the replica's lineage.
  // Another server's list says nothing about this account's replica.
  const meta = other ? undefined : foreignNotes.list(vaultID).find((n) => n.id === noteID);
  // The list follows the book's binding: once that is another account, the
  // last row this one saw stays.
  let last = meta;
  const row = () => {
    if (offline.scopeForVault(vaultID) === scope) last = foreignNotes.list(vaultID).find((n) => n.id === noteID) ?? last;
    return last;
  };
  const title = (): string | null => row()?.title ?? null;

  // Full probe (lineage gate): /snapshot + metadata. Ack confirmation:
  // GET /state-vector only (falls back to /snapshot on older servers).
  const probe: (full: boolean) => Promise<ServerProbe> = makeServerProbe({
    snapshot: () => own(() => client.getNoteSnapshot(vaultID, noteID)),
    stateVector: () => own(() => client.getNoteStateVector(vaultID, noteID)),
    note: () => own(() => client.getNote(vaultID, noteID)),
  });

  /** `ask`, and that the note was alive on the change read before it. */
  const seenBy = async <T>(ask: () => Promise<T>): Promise<T> => {
    const at = offline.scopeForVault(vaultID) === scope ? offline.cursorOf(vaultID) : 0;
    const r = await ask();
    if (rkey && at > 0) void offline.noteSeen(rkey, at).catch(() => {});
    return r;
  };
  const options: EditorSessionOptions = {
    serverUrl: acct.server_url,
    scope,
    headless: o.headless,
    probeAuth: async () => {
      try {
        await own(() => client.me());
        return 'ok';
      } catch (e) {
        return isAuthFailure(e) ? 'unauthorized' : 'unknown';
      }
    },
    onAuthFailure: () => {
      if (mine()) accounts.markNeedsLogin(key, te.headless.sessionExpired);
      o.onAuthFailure?.();
    },
    // Fresh single-use ticket per (re)connect; 404 → ?token= fallback.
    fetchTicket: () => seenBy(() => own(() => client.createNoteWsTicket(vaultID, noteID, readOnly ? 'read' : undefined))),
    readOnly,
    getToken: ownToken,
    // Also without storage: it tracks what the server confirmed, so unsent
    // text is held and never silently dropped (lib/session-pool.ts).
    offline: rkey
      ? {
          store: offline.store,
          key: rkey,
          initial,
          lineage: { epoch: meta?.crdt_epoch ?? null, createdAt: meta?.created_at ?? null },
          probe: (full) => seenBy(() => probe(full)),
          onConflict: (c) => {
            void offline.reloadConflicts();
            o.onConflict?.(c);
          },
          onRescue: (i) => offline.rescueUnsent(i, scope),
          canRead,
          replaced: () => (accounts.get(key)?.user_id ?? acct.user_id) !== acct.user_id,
          title,
          onUpdateRefused: () => refused.add(`${scope}|${vaultID}|${noteID}`),
          // SPEC-ENTERPRISE §8.8: a 404 is a copy only for reason "deleted".
          goneVerdict: () => offline.goneVerdict(vaultID, noteID, { scope, canRead, changes: (v, after) => own(() => client.getChanges(v, after)) }),
          onAccessLost: () => offline.onAccessLost(vaultID, noteID, rkey),
          onWithheld: async (unsure) => {
            // Taken off the page also when it cannot be written down here.
            const was = row();
            const named = { noteID, title: was?.title ?? '', ...(was?.kind === 'canvas' && { canvas: true }), ...(was?.path && { path: was.path }) };
            const marked = unsure ? offline.withhold(scope, vaultID, [], [{ ...named, ...unsure }]) : offline.withhold(scope, vaultID, [noteID]);
            await marked.catch((e) => console.warn('offline: withheld note not marked', e));
            if (offline.scopeForVault(vaultID) === scope) notes.withhold(vaultID, noteID, te.headless.withheld);
          },
        }
      : undefined,
  };
  return { vaultID, noteID, token, user, options, initial };
}

export function startSession(Ctor: SessionCtor, p: SessionPlan): EditorSession {
  return new Ctor(p.vaultID, p.noteID, p.token, p.user, p.options);
}

// ---- background flush ------------------------------------------------------------

const FLUSH_TIMEOUT_MS = 20_000;
/** Flushes that wait for their turn, one per book. */
const waiting = new Map<string, Promise<void>>();
let lastFlush: Promise<void> = Promise.resolve();
/** Notes whose unsent text the server refused for good: not sent again in the
 *  background, until the note is opened (or edited) again: that asks once more. */
const refused = new Set<string>();

/**
 * Push persisted replicas of `vaultID` that still hold unsent edits,
 * one note at a time, through a headless session (same join + lineage
 * gate + confirmation as the editor). Skips `except` (the note open in
 * the editor). One book at a time: a book asked for while another flush
 * runs waits for its turn, and asking twice shares it. `account`: send that
 * account's edits, not the ones of the account the book is bound to.
 */
export function flushPending(vaultID: string, except: string | null = null, account?: string): Promise<void> {
  const turn = `${account ?? ''}|${vaultID}`;
  const queued = waiting.get(turn);
  if (queued) return queued;
  const run = lastFlush.then(async () => {
    waiting.delete(turn);
    try {
      const a = account ? accounts.get(account) : null;
      if (account && !a) return;
      const ids = a ? offline.pendingNotes(vaultID, null, offline.scopeOfAccount(a)) : offline.pendingNotes(vaultID, except);
      if (!ids.length) return;
      const Ctor = await loadEditorSession();
      for (const noteID of ids) {
        if (!offline.browserOnline) return;
        // A session of the note is alive (open or held): it sends its own.
        if (!a && editorPool.peek(vaultID, noteID)) continue;
        if (refused.has(`${a ? offline.scopeOfAccount(a) : offline.scopeForVault(vaultID)}|${vaultID}|${noteID}`)) continue;
        const plan = await planSession(vaultID, noteID, { headless: true, account });
        if (typeof plan === 'string' || !plan.initial) continue;
        if (a && offline.store.isAttached(plan.options.offline!.key)) continue;
        const s = startSession(Ctor, plan);
        try {
          await waitSettled(s);
        } finally {
          s.destroy();
        }
      }
    } catch (e) {
      console.warn('offline: background flush failed', e);
    }
  });
  waiting.set(turn, run);
  lastFlush = run;
  return run;
}

function waitSettled(s: EditorSession): Promise<void> {
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = () => {
      if (s.isDestroyed || s.stopped || !s.unsent || Date.now() - started > FLUSH_TIMEOUT_MS) {
        resolve();
        return;
      }
      if (s.liveSynced) void s.confirmNow();
      setTimeout(tick, 500);
    };
    setTimeout(tick, 300);
  });
}

// ---- task toggle from the reader -------------------------------------------

const TOGGLE_JOIN_MS = 8_000;

/** One ranged change: replace [from, to) with `insert`. */
export type HeadlessEdit = { from: number; to: number; insert: string };

/**
 * Apply a planned ranged edit to a note from the reader. When a pane
 * has the note open, its live session takes the edit; otherwise join
 * the note's live doc headless (empty doc, wait for the server's
 * SyncStep2 — CRDT client protocol §2). `plan` runs on the *current*
 * CRDT text and returns disjoint edits (one transaction), null when the
 * target is gone, or an error message. Returns the new text. Used by
 * task toggles, embed size/alignment and table edits from the reader.
 */
export async function editHeadless(
  vaultID: string,
  noteID: string,
  plan: (text: string) => HeadlessEdit | HeadlessEdit[] | null | string,
  missing: string = te.headless.noteChanged,
): Promise<{ text: string } | { error: string }> {
  // Viewer / mirror book: an edit — never mint a ticket.
  if (books.isReadOnly(vaultID)) return { error: te.headless.readOnly };
  const apply = (s: EditorSession): { text: string } | { error: string } => {
    const planned = plan(s.ytext.toString());
    if (typeof planned === 'string') return { error: planned };
    if (!planned) return { error: missing };
    const edits = Array.isArray(planned) ? planned : [planned];
    s.ydoc.transact(() => {
      for (const e of [...edits].sort((a, b) => b.from - a.from)) {
        if (e.to > e.from) s.ytext.delete(e.from, e.to - e.from);
        if (e.insert) s.ytext.insert(e.from, e.insert);
      }
    });
    return { text: s.ytext.toString() };
  };
  const live = editorPool.peek(vaultID, noteID);
  if (live && live.editable && !live.isDestroyed) return apply(live);
  const Ctor = await loadEditorSession();
  const p = await planSession(vaultID, noteID, { headless: true });
  if (typeof p === 'string') return { error: p };
  const s = startSession(Ctor, p);
  try {
    const started = Date.now();
    while (!s.editable && !s.stopped && !s.isDestroyed && Date.now() - started < TOGGLE_JOIN_MS) {
      await new Promise((r) => setTimeout(r, 80));
    }
    if (!s.editable || s.isDestroyed) return { error: te.headless.noLive };
    if (s.emptyAtSync) return { error: te.headless.uninitialised };
    const r = apply(s);
    if ('error' in r) return r;
    // Let the update reach the server (or the offline replica).
    const sent = Date.now();
    while (s.unsent && !s.isDestroyed && Date.now() - sent < 4_000) {
      if (s.liveSynced) void s.confirmNow();
      await new Promise((r) => setTimeout(r, 150));
    }
    return r;
  } finally {
    // Held by the pool when the edit is not safe yet.
    editorPool.release(editorPool.adopt(s));
  }
}

/** A headless write: the new text, plus the changeset to offer "Desfazer"
 *  with when the executor wrote it (SPEC-OPS §12). */
export type HeadlessWrite = { text: string; changesetID?: string } | { error: string };

const taskGone = (): string => te.headless.taskGone;

/** Applies planned op edits to a live session: ONE transaction with the
 *  tracked origin `lumi:op`, one undo step (SPEC-OPS §11). */
export function applyAsOp(s: EditorSession, edits: readonly HeadlessEdit[]): void {
  s.undoManager.addTrackedOrigin(ORIGIN_OP);
  s.undoManager.stopCapturing();
  s.ydoc.transact(() => {
    for (const e of [...edits].sort((a, b) => b.from - a.from)) {
      if (e.to > e.from) s.ytext.delete(e.from, e.to - e.from);
      if (e.insert) s.ytext.insert(e.from, e.insert);
    }
  }, ORIGIN_OP);
  s.undoManager.stopCapturing();
}

/** The server has no operations executor (before lumi-ops/1): its 404 /
 *  405 / 501 carries no `message_pt`. */
function opsUnsupported(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 404 || e.status === 405 || e.status === 501) && !e.body.message_pt;
}

/**
 * Change the status of the task drawn at `at` of a note from the reader
 * (SPEC-PROJECTS §2.3): a click advances it (`{cycle: true}`, the
 * default), the picker sets a status and/or a modifier — `task.setStatus`
 * (SPEC-OPS §7.2, §11). `body` is the text the reader rendered.
 *
 *  - A pane holds the note live: plan on the CRDT text and apply in one
 *    `lumi:op` transaction (undoable from that pane).
 *  - Otherwise: the executor (`POST /ops`, content address), which
 *    returns a changeset the caller offers to undo. This replaces the
 *    headless WS join.
 *  - A task the planners do not see (inside a quote), a server without
 *    the executor, or no network (the offline replica keeps the edit
 *    pending): the minimal character change through a headless session.
 */
export async function toggleTaskHeadless(vaultID: string, noteID: string, at: TaskPlace, body: string, change: StatusChange = { cycle: true }): Promise<HeadlessWrite> {
  if (books.isReadOnly(vaultID)) return { error: te.headless.readOnly };
  const [{ followTask, taskStatusChanges }, tasks, { taskStatuses }] = await Promise.all([import('./task-status-edit.ts'), import('./ops/tasks.ts'), import('./task-statuses.svelte.ts')]);
  const set = taskStatuses.set(vaultID);
  const ctx = { task_statuses: taskStatuses.ctx(vaultID) };
  const local = (text: string) => {
    const p = followTask(body, text, at);
    return p && (taskStatusChanges(text, p, change, set)?.changes ?? null);
  };
  const live = editorPool.peek(vaultID, noteID);
  if (live && live.editable && !live.isDestroyed) {
    const text = live.ytext.toString();
    const p = followTask(body, text, at);
    const r = p && taskStatusChanges(text, p, change, set);
    if (!r) return { error: taskGone() };
    const planned = tasks.taskStatusEditsAt(text, r.marker.box, change, ctx) ?? r.changes;
    if (planned.length) applyAsOp(live, planned);
    return { text: live.ytext.toString() };
  }
  const r = taskStatusChanges(body, at, change, set);
  if (!r) return { error: taskGone() };
  if (!r.changes.length) return { text: body }; // a NON_TASK click: nothing to write
  // A click goes out as the explicit next symbol, so a retried request
  // stays idempotent (like task.toggle's `checked`).
  const wire = change.cycle ? { symbol: set.of(r.marker.symbol).next } : change;
  const call = tasks.taskStatusCallAt(body, r.marker.box, wire);
  if (call) {
    try {
      const res0 = await opsCall(vaultID, [{ op: call.op, note: noteID, args: call.args }]);
      const res = res0.results[0];
      if (!res?.ok) return { error: (locale() === 'pt-BR' ? res?.error?.message_pt : null) ?? taskGone() };
      const planned = tasks.planTaskStatus(body, call, ctx);
      const text = planned.ok ? planned.edits.reduceRight((t, e) => t.slice(0, e.from) + e.insert + t.slice(e.to), body) : body;
      return res0.changeset_id ? { text, changesetID: res0.changeset_id } : { text };
    } catch (e) {
      if (!(isNetworkError(e) || opsUnsupported(e))) {
        return { error: e instanceof ApiError ? ((locale() === 'pt-BR' ? e.body.message_pt : null) ?? e.message) : te.headless.taskUnchanged };
      }
      // offline / older server: the headless session below
    }
  }
  return editHeadless(vaultID, noteID, local, taskGone());
}

let tableChain: Promise<unknown> = Promise.resolve();

/** Table edits from the reader, one after the other (lib/table-reader.ts). */
export function editTableHeadless(vaultID: string, noteID: string, req: import('./table-reader.ts').TableEditRequest): Promise<{ text: string } | { error: string }> {
  const run = async () => {
    const { planOnText } = await import('./table-reader.ts');
    return editHeadless(vaultID, noteID, (text) => planOnText(text, req), te.headless.tableChanged);
  };
  const next = tableChain.then(run, run);
  tableChain = next.catch(() => {});
  return next;
}

// ---- shared sessions for panes -------------------------------------------------


/** Live sessions shared by every pane (SPEC-PARTE2 §3): two panes on
 *  one note share one session / Y.Doc. */
export const editorPool = new SessionPool<EditorSession>(undefined, (v) => offline.scopeForVault(v));
editorPool.onheld = (held) => (offline.held = held.map((s) => s.scope ?? ''));
editorPool.onopen = (all) => (offline.open = all);

/** `origin|user` that may join the book's notes now; null while its account
 *  is missing or needs a sign-in. Reactive. */
export function bindingOf(vaultID: string): string | null {
  const b = books.bookForVault(vaultID);
  return b && accounts.get(books.accountKeyOf(b))?.status === 'ok' ? offline.scopeForVault(vaultID) : null;
}

/** The view must let go of this session: it stopped for good (a lineage
 *  conflict, a rebuild, a wipe), its sign-in ended, or the book is bound to
 *  another account now. The pool still sends what it holds. Reactive. */
export function sessionOver(s: EditorSession): boolean {
  return !!s.lineageConflict || !!s.rejoin || (s.scope != null && s.scope !== bindingOf(s.vaultID));
}

// Closing the tab is the one exit no session survives: ask while some text is
// neither on the server nor on this device. A store that works takes it on
// `pagehide`, so the question comes up without one, or when it is failing.
// What the download banner offers is in memory only as well.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => {
    if (editorPool.losesOnClose || tabText.size || offline.offers.length) e.preventDefault();
  });
}

/** Nothing typed is open or only in this tab: a reload takes nothing away. */
export const reloadsClean = (): boolean =>
  !offline.open.length && !offline.held.length && !editorPool.losesOnClose && !tabText.size && !offline.offers.length && !hasUnsaved() && !isSaving();
export const page = { reload: (): void => location.reload() };

// The reader of a note this tab edits live follows the session's text
// on feed changes, without a /content round trip.
notes.liveBody = (vaultID, noteID) => {
  const s = editorPool.peek(vaultID, noteID);
  return s && s.editable && !s.isDestroyed ? s.ytext.toString() : null;
};

/**
 * Take a reference on the note's live session, joining it when no pane
 * holds one yet. Returns a user-facing error string when the book's
 * account cannot edit. Release with `editorPool.release(s)`.
 */
export async function acquireEditorSession(vaultID: string, noteID: string): Promise<EditorSession | string> {
  const live = editorPool.peek(vaultID, noteID);
  if (live) return editorPool.acquire(vaultID, noteID, () => live);
  const Ctor = await loadEditorSession();
  let plan = await planSession(vaultID, noteID);
  // The book may have changed accounts while we planned.
  if (typeof plan !== 'string' && plan.options.scope && plan.options.scope !== offline.scopeForVault(vaultID)) plan = await planSession(vaultID, noteID);
  if (typeof plan === 'string') return plan;
  const ready = plan;
  // Another pane may have joined while we planned: share it.
  return editorPool.acquire(vaultID, noteID, () => startSession(Ctor, ready));
}
