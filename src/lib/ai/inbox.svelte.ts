// AI inbox (docs/SPEC-AI.md §6.3, §6.5, §7): pending confirmations the
// user must decide and the agent activity seen this session. Lazy chunk,
// loaded by the shell (ai-shell.svelte.ts) on the first `ai.*` feed
// event or when an account is known to hold agent tokens.
//
//   - `ai.confirm` (token owner's streams) and `GET /api/ai/confirmations`
//     fill `queue`; a person decides from this session (client `web`):
//     approve or deny. Nothing is decided on its own: an undecided
//     request simply expires (120 s) and leaves the queue.
//   - `ai.changeset` fills `activity`; for the token owner a toast offers
//     "Desfazer alteração da IA" (`POST /api/changesets/:id/revert`).
//     Other members only see it in the activity list (§13: book admins
//     cannot revert another member's AI changes in 3.1).

import type { ApiClient } from '../api.ts';
import type { AIChangesetEvent, AIConfirmEvent } from '../feed.ts';
import { ApiError } from '../types.ts';
import ta from '../i18n/catalog/ai.ts';
import { fmt, plural, locale } from '../i18n/core.svelte.ts';
import { accounts } from '../accounts.svelte.ts';
import { books } from '../books.svelte.ts';
import { foreignNotes } from '../foreign-notes.svelte.ts';
import { vaults } from '../vaults.svelte.ts';
import { toasts, type ToastAction } from '../toasts.svelte.ts';
import { undoChangeset, UNDO_TOAST_MS } from '../headless-undo.ts';
import { decideConfirmation, listConfirmations, listTokens } from './api.ts';

export interface ConfirmItem {
  id: string;
  accountKey: string;
  vault_id: string;
  token_name: string;
  runtime: string;
  ops: string[];
  notes: string[];
  reasons: string[];
  adds_remote_urls: boolean;
  /** Epoch ms. */
  expires_at: number;
  busy: boolean;
  error: string | null;
}

export interface ActivityItem {
  changeset_id: string;
  accountKey: string;
  vault_id: string;
  token_name: string;
  origin: string;
  ops: string[];
  notes: string[];
  reverts: string | null;
  at: number;
  /** The viewer is the token owner: may undo it. */
  mine: boolean;
  undone: boolean;
}

export interface InboxDeps {
  client(accountKey: string): ApiClient | null;
  userID(accountKey: string): string | null;
  noteTitle(vaultID: string, noteID: string): string;
  bookName(vaultID: string): string;
  toast(text: string, ms: number, action: ToastAction): void;
  undo(vaultID: string, changesetID: string): Promise<boolean>;
  now(): number;
}

export const MAX_ACTIVITY = 30;

const defaultDeps: InboxDeps = {
  client: (k) => (accounts.get(k) ? accounts.client(k) : null),
  userID: (k) => accounts.get(k)?.user_id ?? null,
  // The open book's list, or a cross-book pane's (SPEC-PARTE2 §3.1).
  noteTitle: (v, id) => foreignNotes.list(v).find((n) => n.id === id)?.title || id,
  bookName: (v) => books.bookForVault(v)?.name ?? vaults.list.find((x) => x.id === v)?.name ?? 'livro',
  toast: (text, ms, action) => void toasts.push(text, 'info', ms, action),
  undo: (v, id) => undoChangeset(v, id),
  now: () => Date.now(),
};

const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Checks an `ai.*` feed payload (the shell parser only checks vault_id). */
export function normalizeAIEvent(p: any): AIChangesetEvent | AIConfirmEvent | null {
  if (!p || typeof p !== 'object' || !str(p.vault_id)) return null;
  if (p.type === 'ai.changeset') {
    if (!str(p.changeset_id)) return null;
    return {
      type: 'ai.changeset',
      vault_id: p.vault_id,
      changeset_id: p.changeset_id,
      origin: str(p.origin) ? p.origin : 'ai',
      user_id: str(p.user_id) ? p.user_id : '',
      token_name: str(p.token_name) ? p.token_name : undefined,
      ops: strs(p.ops),
      notes: strs(p.notes),
      reverts: str(p.reverts) ? p.reverts : undefined,
      created_at: str(p.created_at) ? p.created_at : undefined,
    };
  }
  if (p.type === 'ai.confirm') {
    if (!str(p.confirmation_id) || !str(p.expires_at)) return null;
    return {
      type: 'ai.confirm',
      confirmation_id: p.confirmation_id,
      vault_id: p.vault_id,
      token_name: str(p.token_name) ? p.token_name : '',
      runtime: str(p.runtime) ? p.runtime : '',
      ops: strs(p.ops),
      notes: strs(p.notes),
      reasons: strs(p.reasons),
      adds_remote_urls: p.adds_remote_urls === true,
      expires_at: p.expires_at,
    };
  }
  return null;
}

function ms(iso: string | undefined): number {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : 0;
}

export class AIInbox {
  queue = $state<ConfirmItem[]>([]);
  activity = $state<ActivityItem[]>([]);
  /** Esc tucks the dialog into a small pill; a new request reopens it. */
  minimized = $state(false);
  private deps: InboxDeps;

  constructor(deps: Partial<InboxDeps> = {}) {
    this.deps = { ...defaultDeps, ...deps };
  }

  get current(): ConfirmItem | null {
    return this.queue[0] ?? null;
  }

  onFeed(key: string, raw: AIChangesetEvent | AIConfirmEvent): void {
    const ev = normalizeAIEvent(raw);
    if (!ev) return;
    if (ev.type === 'ai.confirm') this.addConfirm(key, ev);
    else this.addChangeset(key, ev);
  }

  // ---- confirmations ----------------------------------------------------------

  private addConfirm(key: string, ev: Omit<AIConfirmEvent, 'type'>): void {
    const exp = ms(ev.expires_at);
    if (exp <= this.deps.now()) return;
    const item: ConfirmItem = {
      id: ev.confirmation_id,
      accountKey: key,
      vault_id: ev.vault_id,
      token_name: ev.token_name || ta.inbox.tokenFallback,
      runtime: ev.runtime,
      ops: ev.ops,
      notes: ev.notes,
      reasons: ev.reasons,
      adds_remote_urls: ev.adds_remote_urls,
      expires_at: exp,
      busy: false,
      error: null,
    };
    const i = this.queue.findIndex((c) => c.id === item.id);
    if (i >= 0) {
      const next = [...this.queue];
      next[i] = { ...item, busy: next[i].busy, error: next[i].error };
      this.queue = next;
      return;
    }
    this.queue = [...this.queue, item];
    this.minimized = false;
  }

  /** `GET /api/ai/confirmations` for one account (boot, reconnect). Token
   *  names come from the account's token list (the row has the id). */
  async loadPending(key: string): Promise<void> {
    const c = this.deps.client(key);
    if (!c) return;
    let rows;
    try {
      rows = await listConfirmations(c);
    } catch {
      return; // old server (404), offline: the feed still delivers new ones
    }
    const live = new Set(rows.filter((r) => r.status === 'pending').map((r) => r.id));
    // Drop this account's items the server no longer lists as pending.
    this.queue = this.queue.filter((q) => q.accountKey !== key || live.has(q.id) || q.error != null);
    if (live.size === 0) return;
    const names = new Map<string, { name: string; runtime: string }>();
    try {
      for (const t of await listTokens(c)) names.set(t.id, { name: t.name, runtime: t.runtime });
    } catch {
      // names are cosmetic
    }
    for (const r of rows) {
      if (r.status !== 'pending') continue;
      const t = names.get(r.token_id);
      this.addConfirm(key, {
        confirmation_id: r.id,
        vault_id: r.vault_id,
        token_name: t?.name ?? '',
        runtime: t?.runtime ?? '',
        ops: r.summary?.ops ?? [],
        notes: r.summary?.notes ?? [],
        reasons: r.reasons ?? [],
        adds_remote_urls: r.summary?.adds_remote_urls === true,
        expires_at: r.expires_at,
      });
    }
  }

  /** Approve or deny from this session (SPEC-AI §6.3 step 2). */
  async decide(id: string, approve: boolean): Promise<boolean> {
    const item = this.queue.find((q) => q.id === id);
    if (!item || item.busy) return false;
    const c = this.deps.client(item.accountKey);
    if (!c) {
      this.patch(id, { error: ta.errors.accountGone });
      return false;
    }
    this.patch(id, { busy: true, error: null });
    try {
      const v = await decideConfirmation(c, id, approve);
      if (approve && v && v.status !== 'approved') {
        this.patch(id, { busy: false, error: statusText(v.status) });
        return false;
      }
      this.remove(id);
      return true;
    } catch (e) {
      this.patch(id, { busy: false, error: decideError(e) });
      return false;
    }
  }

  /** Close a finished or failed item locally (never denies). */
  remove(id: string): void {
    this.queue = this.queue.filter((q) => q.id !== id);
    if (this.queue.length === 0) this.minimized = false;
  }

  /** Expired requests leave the queue (the server expires them too). */
  prune(now = this.deps.now()): void {
    const keep = this.queue.filter((q) => q.expires_at > now || q.busy);
    if (keep.length !== this.queue.length) this.queue = keep;
    if (keep.length === 0) this.minimized = false;
  }

  private patch(id: string, p: Partial<ConfirmItem>): void {
    this.queue = this.queue.map((q) => (q.id === id ? { ...q, ...p } : q));
  }

  // ---- activity ---------------------------------------------------------------

  private addChangeset(key: string, ev: AIChangesetEvent): void {
    if (this.activity.some((a) => a.changeset_id === ev.changeset_id)) return;
    const uid = this.deps.userID(key);
    const mine = !!uid && uid === ev.user_id;
    const item: ActivityItem = {
      changeset_id: ev.changeset_id,
      accountKey: key,
      vault_id: ev.vault_id,
      token_name: ev.token_name ?? '',
      origin: ev.origin,
      ops: ev.ops,
      notes: ev.notes,
      reverts: ev.reverts ?? null,
      at: ms(ev.created_at) || this.deps.now(),
      mine,
      undone: false,
    };
    let next = [item, ...this.activity];
    if (item.reverts) next = next.map((a) => (a.changeset_id === item.reverts ? { ...a, undone: true } : a));
    this.activity = next.slice(0, MAX_ACTIVITY);
    // Only the token owner gets the toast (an action they can take).
    if (mine && !item.reverts) {
      this.deps.toast(changeText(item, this.deps), UNDO_TOAST_MS + 4000, {
        label: ta.inbox.undoChange,
        run: () => void this.undo(item.changeset_id),
      });
    }
  }

  /** "Desfazer alteração da IA" (SPEC-AI §6.5). */
  async undo(changesetID: string): Promise<boolean> {
    const a = this.activity.find((x) => x.changeset_id === changesetID);
    if (!a || !a.mine || a.undone || a.reverts) return false;
    const ok = await this.deps.undo(a.vault_id, changesetID);
    if (ok) this.activity = this.activity.map((x) => (x.changeset_id === changesetID ? { ...x, undone: true } : x));
    return ok;
  }

  noteLabel(vaultID: string, ids: string[]): string {
    return notesLabel(vaultID, ids, this.deps);
  }

  bookName(vaultID: string): string {
    return this.deps.bookName(vaultID);
  }

  clear(): void {
    this.queue = [];
    this.activity = [];
    this.minimized = false;
  }
}

function notesLabel(vaultID: string, ids: string[], deps: Pick<InboxDeps, 'noteTitle' | 'bookName'>): string {
  if (ids.length === 0) return deps.bookName(vaultID);
  if (ids.length === 1) return deps.noteTitle(vaultID, ids[0]);
  return plural(ta.inbox.notes, ids.length);
}

/** Toast copy: "Alteração da IA em <nota>". */
export function changeText(a: Pick<ActivityItem, 'vault_id' | 'notes'>, deps: Pick<InboxDeps, 'noteTitle' | 'bookName'>): string {
  return fmt(ta.inbox.change, { where: notesLabel(a.vault_id, a.notes, deps) });
}

function statusText(status: string): string {
  switch (status) {
    case 'denied': return ta.errors.denied;
    case 'expired': return ta.errors.expired;
    case 'used': return ta.errors.used;
    default: return ta.errors.decided;
  }
}

function decideError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 404) return ta.errors.expiredOrDecided;
    if (e.code === 'confirmation_needs_app') return ta.errors.needsApp;
    if (e.status === 0) return ta.errors.offlineRetry;
    // The server's own pt-BR wording only fits the pt-BR UI.
    if (e.body?.message_pt && locale() === 'pt-BR') return e.body.message_pt;
  }
  return ta.errors.decide;
}

export const aiInbox = new AIInbox();
