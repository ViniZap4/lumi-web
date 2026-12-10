// Comment writes (docs/SPEC-QUADRO-VIVO.md §10.2): every `comment.*` op
// goes to the executor, because the author comes from the server session
// (never from args or text). Offline on a bound book a new comment or a
// reply is kept as Pendente (per device, with its idempotency key) and
// sent on reconnect (§10.2 "Live sessions"). Drafts are kept per note, per
// device. Lazy chunk (projects).

import { isNetworkError, ops } from '../api.ts';
import { ulid } from '../ops-wire.ts';

export interface PendingComment {
  key: string;
  vault: string;
  note: string;
  op: 'comment.add' | 'comment.reply';
  args: { body: string; re?: string };
  at: number;
}

const PKEY = 'lumi.comments.pending';
const DKEY = 'lumi.comments.draft:';

function readPending(): PendingComment[] {
  try {
    const v = JSON.parse(localStorage.getItem(PKEY) ?? '[]');
    return Array.isArray(v) ? (v as PendingComment[]) : [];
  } catch {
    return [];
  }
}
function writePending(l: PendingComment[]): void {
  try {
    localStorage.setItem(PKEY, JSON.stringify(l));
  } catch {
    /* quota or private mode */
  }
}

export function pendingFor(vault: string, note: string): PendingComment[] {
  return readPending().filter((p) => p.vault === vault && p.note === note);
}

export function draftOf(vault: string, note: string): string {
  try {
    return localStorage.getItem(DKEY + vault + ':' + note) ?? '';
  } catch {
    return '';
  }
}
export function saveDraft(vault: string, note: string, text: string): void {
  try {
    if (text) localStorage.setItem(DKEY + vault + ':' + note, text);
    else localStorage.removeItem(DKEY + vault + ':' + note);
  } catch {
    /* private mode */
  }
}

export type CommentWrite = { ok: true; changeset?: string; result?: unknown } | { ok: false; offline?: boolean; pending?: boolean; message?: string };

/** One `comment.*` op on a note, through the executor. */
export async function commentOp(vault: string, note: string, op: string, args: Record<string, unknown>, key = ulid()): Promise<CommentWrite> {
  try {
    const r = await ops(vault, [{ op, note, args }], { key });
    const res = r.results[0];
    if (!res?.ok) return { ok: false, message: res?.error?.message_pt };
    return { ok: true, changeset: r.changeset_id, result: res.result };
  } catch (e) {
    if (isNetworkError(e)) {
      if (op === 'comment.add' || op === 'comment.reply') {
        writePending([...readPending(), { key, vault, note, op, args: args as PendingComment['args'], at: Date.now() }]);
        return { ok: false, offline: true, pending: true };
      }
      return { ok: false, offline: true };
    }
    return { ok: false, message: (e as Error).message };
  }
}

let flushing = false;
/** Sends the Pendente comments, oldest first, each with its own key. */
export async function flushPendingComments(): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (const p of readPending()) {
      try {
        const r = await ops(p.vault, [{ op: p.op, note: p.note, args: p.args }], { key: p.key });
        if (r.results[0]?.ok || r.results[0]?.error) writePending(readPending().filter((x) => x.key !== p.key));
        if (r.results[0]?.ok) sent++;
      } catch (e) {
        if (isNetworkError(e)) break;
        writePending(readPending().filter((x) => x.key !== p.key));
      }
    }
  } finally {
    flushing = false;
  }
  return sent;
}
