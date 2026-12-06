// Offline quick capture (SPEC-PROJECTS-V2 §6.1): on a bound book a capture
// line typed offline is kept as **Pendente** and sent as `issue.create`
// with its idempotency key when the connection is back. No file and no
// issue key exist until the server assigns one (no provisional names).
// Persisted per vault in localStorage (a handful of short lines).

import { ulid } from '../ops-wire.ts';

export interface PendingCapture {
  /** Idempotency key: the same request is never created twice. */
  key: string;
  /** The line as typed (shown while pending). */
  line: string;
  /** The `issue.create` arguments, resolved at capture time. */
  args: Record<string, unknown>;
  at: number;
  /** The server refused it: the message (kept until the user drops it). */
  error?: string;
}

const KEY = 'lumi.p2.pending:';

export function loadPending(vaultID: string): PendingCapture[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY + vaultID) ?? '[]');
    return Array.isArray(v) ? (v as PendingCapture[]).filter((p) => p && typeof p.key === 'string' && typeof p.line === 'string') : [];
  } catch {
    return [];
  }
}

export function savePending(vaultID: string, list: readonly PendingCapture[]): void {
  try {
    if (list.length) localStorage.setItem(KEY + vaultID, JSON.stringify(list));
    else localStorage.removeItem(KEY + vaultID);
  } catch {
    /* private mode: the list lives in memory only */
  }
}

export function newPending(line: string, args: Record<string, unknown>): PendingCapture {
  return { key: ulid(), line, args, at: Date.now() };
}
