// Builds EditorSessions for a (vault, note) of the active books, with
// the offline replica wired in. Shared by the editor view and the
// background flusher. Eager module: the Yjs/editor chunk is only
// imported on demand (`loadEditorSession`).

import { accounts } from './accounts.svelte.ts';
import { books } from './books.svelte.ts';
import { offline } from './offline.svelte.ts';
import { notes } from './notes.svelte.ts';
import { isAuthFailure, createNoteWsTicket, getNoteSnapshot, getNoteStateVector, getNote } from './api.ts';
import { makeServerProbe } from './lineage.ts';
import { serverLabel } from './serverurl.ts';
import { SessionPool } from './session-pool.ts';
import type { ConflictCopy, ReplicaRecord } from './offline-store.ts';
import type {
  EditorSession,
  EditorSessionOptions,
  ServerProbe,
} from './editor-session.svelte.ts';
import type { SessionUser } from './types.ts';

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
  onConflict?: (c: ConflictCopy) => void;
  onAuthFailure?: () => void;
}

/**
 * Everything needed to construct a session on the book's account.
 * Returns a user-facing error string when that is impossible.
 */
export async function planSession(vaultID: string, noteID: string, o: PlanOpts = {}): Promise<SessionPlan | string> {
  const book = books.bookForVault(vaultID);
  const key = book ? books.accountKeyOf(book) : null;
  const acct = key ? accounts.get(key) : null;
  const user = key ? accounts.user(key) : null;
  if (!book || !key || !acct || !user) return 'Nenhuma conta deste aparelho está ligada a este livro.';
  const token = accounts.tokenFor(key);
  if (!token) return `Entre em ${serverLabel(acct.server_url)} para editar.`;
  const client = accounts.client(key);
  // Viewers and mirror books get a read-only live view (mode "read").
  const readOnly = books.isReadOnly(vaultID);

  const rkey = offline.keyFor(vaultID, noteID);
  let initial: ReplicaRecord | null = null;
  if (rkey && offline.store.available) {
    try {
      initial = await offline.store.loadReplica(rkey);
    } catch {
      initial = null;
    }
  }
  const meta = notes.vaultID === vaultID ? notes.list.find((n) => n.id === noteID) : undefined;

  // Full probe (lineage gate): /snapshot + metadata. Ack confirmation:
  // GET /state-vector only (falls back to /snapshot on older servers).
  const probe: (full: boolean) => Promise<ServerProbe> = makeServerProbe({
    snapshot: () => getNoteSnapshot(vaultID, noteID),
    stateVector: () => getNoteStateVector(vaultID, noteID),
    note: () => getNote(vaultID, noteID),
  });

  const options: EditorSessionOptions = {
    serverUrl: acct.server_url,
    headless: o.headless,
    probeAuth: async () => {
      try {
        await client.me();
        return 'ok';
      } catch (e) {
        return isAuthFailure(e) ? 'unauthorized' : 'unknown';
      }
    },
    onAuthFailure: () => {
      accounts.markNeedsLogin(key, 'sessão expirada');
      o.onAuthFailure?.();
    },
    // Fresh single-use ticket per (re)connect; 404 → ?token= fallback.
    fetchTicket: () => createNoteWsTicket(vaultID, noteID, readOnly ? 'read' : undefined),
    readOnly,
    getToken: () => accounts.tokenFor(key),
    offline: !readOnly && rkey && offline.store.available
      ? {
          store: offline.store,
          key: rkey,
          initial,
          lineage: { epoch: meta?.crdt_epoch ?? null, createdAt: meta?.created_at ?? null },
          probe,
          onConflict: (c) => {
            void offline.reloadConflicts();
            o.onConflict?.(c);
          },
          title: () => (notes.vaultID === vaultID ? (notes.list.find((n) => n.id === noteID)?.title ?? null) : null),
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
let flushing: Promise<void> | null = null;

/**
 * Push persisted replicas of `vaultID` that still hold unsent edits,
 * one note at a time, through a headless session (same join + lineage
 * gate + confirmation as the editor). Skips `except` (the note open in
 * the editor). Re-entrant calls share the running flush.
 */
export function flushPending(vaultID: string, except: string | null = null): Promise<void> {
  if (flushing) return flushing;
  flushing = (async () => {
    try {
      const ids = offline.pendingNotes(vaultID, except);
      if (!ids.length) return;
      const Ctor = await loadEditorSession();
      for (const noteID of ids) {
        if (!offline.browserOnline) return;
        const plan = await planSession(vaultID, noteID, { headless: true });
        if (typeof plan === 'string' || !plan.initial) continue;
        const s = startSession(Ctor, plan);
        try {
          await waitSettled(s);
        } finally {
          s.destroy();
        }
      }
    } catch (e) {
      console.warn('offline: background flush failed', e);
    } finally {
      flushing = null;
    }
  })();
  return flushing;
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
  missing = 'A nota mudou: tente de novo.',
): Promise<{ text: string } | { error: string }> {
  // Viewer / mirror book: an edit — never mint a ticket.
  if (books.isReadOnly(vaultID)) return { error: 'Somente leitura: você não pode alterar esta nota.' };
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
    if (!s.editable || s.isDestroyed) return { error: 'Sem conexão com o editor ao vivo — tente de novo.' };
    if (s.emptyAtSync) return { error: 'Abra a nota no editor para inicializar a edição ao vivo.' };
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
    s.destroy();
  }
}

/** Toggle task `index` of a note from the reader: a single-character
 *  ranged change in one transaction (editHeadless). */
export async function toggleTaskHeadless(vaultID: string, noteID: string, index: number): Promise<{ text: string } | { error: string }> {
  const { taskToggle } = await import('./markdown.ts');
  return editHeadless(vaultID, noteID, (text) => taskToggle(text, index), 'Tarefa não encontrada (a nota mudou?).');
}

let tableChain: Promise<unknown> = Promise.resolve();

/** Table edits from the reader, one after the other (lib/table-reader.ts). */
export function editTableHeadless(vaultID: string, noteID: string, req: import('./table-reader.ts').TableEditRequest): Promise<{ text: string } | { error: string }> {
  const run = async () => {
    const { planOnText } = await import('./table-reader.ts');
    return editHeadless(vaultID, noteID, (text) => planOnText(text, req), 'A tabela mudou: tente de novo.');
  };
  const next = tableChain.then(run, run);
  tableChain = next.catch(() => {});
  return next;
}

// ---- shared sessions for panes -------------------------------------------------


/** Live sessions shared by every pane (SPEC-PARTE2 §3): two panes on
 *  one note share one session / Y.Doc. */
export const editorPool = new SessionPool<EditorSession>();

/**
 * Take a reference on the note's live session, joining it when no pane
 * holds one yet. Returns a user-facing error string when the book's
 * account cannot edit. Release with `editorPool.release(s)`.
 */
export async function acquireEditorSession(vaultID: string, noteID: string): Promise<EditorSession | string> {
  const live = editorPool.peek(vaultID, noteID);
  if (live) return editorPool.acquire(vaultID, noteID, () => live);
  const Ctor = await loadEditorSession();
  const plan = await planSession(vaultID, noteID);
  if (typeof plan === 'string') return plan;
  // Another pane may have joined while we planned: share it.
  return editorPool.acquire(vaultID, noteID, () => startSession(Ctor, plan));
}
