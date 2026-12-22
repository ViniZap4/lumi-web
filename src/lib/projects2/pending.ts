// Offline quick capture (SPEC-PROJECTS-V2 §6.1): on a bound book a capture
// line typed offline is kept as **Pendente** and sent as `issue.create`
// with its idempotency key when the connection is back. No file and no
// issue key exist until the server assigns one (no provisional names).
//
// Kept per account and book in localStorage (a handful of short lines), so
// only its author ever sends it. It is unsent text like any other: in the
// sign-out export, then wiped with the replicas (lib/conv-local.ts).
// Captures of before the account was kept are never sent: their author is
// unknown. The project view and the next sign-out offer them for export.

import { offline } from '../offline.svelte.ts';
import { ORPHAN_DIRTY_RETENTION_MS } from '../offline-store.ts';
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
export type CaptureItem = { vaultID: string; noteID: string; title: string; text: string };

const KEY = 'lumi.p2.captures:';
/** Without an account (`<prefix><vault>`), until 0.4. */
const LEGACY = 'lumi.p2.pending:';

/** What the storage refused (private mode, quota): this tab's memory. */
const memory = new Map<string, string>();
const keyOf = (scope: string, vault: string): string => `${KEY}${scope}|${encodeURIComponent(vault)}`;

function read(k: string): PendingCapture[] {
  try {
    const v = JSON.parse(memory.get(k) ?? localStorage.getItem(k) ?? '[]');
    return Array.isArray(v) ? (v as PendingCapture[]).filter((p) => p && typeof p.key === 'string' && typeof p.line === 'string') : [];
  } catch {
    return [];
  }
}

function write(k: string, list: readonly PendingCapture[]): void {
  memory.delete(k);
  try {
    if (list.length) localStorage.setItem(k, JSON.stringify(list));
    else localStorage.removeItem(k);
  } catch {
    if (list.length) memory.set(k, JSON.stringify(list));
  }
  noteQueued();
}

function keys(prefix: string): string[] {
  const out = new Set(memory.keys());
  try {
    for (let i = 0; i < localStorage.length; i++) out.add(localStorage.key(i) ?? '');
  } catch {
    /* storage unavailable */
  }
  return [...out].filter((k) => k.startsWith(prefix));
}

/** [scope, vault] of a key: scope is `origin|user`, both URI-encoded. */
function whose(k: string): [string, string] {
  const [origin, user, vault] = k.slice(KEY.length).split('|');
  return [`${origin}|${user}`, decodeURIComponent(vault ?? '')];
}

/** The accounts with captures to send, for "edições a enviar". */
export function noteQueued(): void {
  offline.queued = keys(KEY).map((k) => whose(k)[0]);
}

export const loadPending = (scope: string, vault: string): PendingCapture[] => read(keyOf(scope, vault));

export function addPending(scope: string, vault: string, p: PendingCapture): void {
  write(keyOf(scope, vault), [...loadPending(scope, vault), p]);
}
export function dropPending(scope: string, vault: string, key: string): void {
  write(keyOf(scope, vault), loadPending(scope, vault).filter((p) => p.key !== key));
}
/** The server refused it: it stays, with the reason. */
export function failPending(scope: string, vault: string, key: string, error: string): void {
  const list = loadPending(scope, vault);
  // Wiped meanwhile (a sign-out): nothing to write back.
  if (list.some((p) => p.key === key)) write(keyOf(scope, vault), list.map((p) => (p.key === key ? { ...p, error } : p)));
}

export function newPending(line: string, args: Record<string, unknown>): PendingCapture {
  return { key: ulid(), line, args, at: Date.now() };
}

const item = (vaultID: string) => (p: PendingCapture): CaptureItem => ({ vaultID, noteID: p.key, title: p.line, text: p.line });

/** The captures without an account, of one book or of all. */
export function legacyCaptures(vault?: string): CaptureItem[] {
  return keys(LEGACY).flatMap((k) => {
    const v = k.slice(LEGACY.length);
    return vault == null || v === vault ? read(k).map(item(v)) : [];
  });
}
export function dropLegacy(vault: string): void {
  write(LEGACY + vault, []);
}

/** An account's unsent captures (of one book), for an export. */
export function captureItems(scope: string, vault?: string): CaptureItem[] {
  return keys(KEY).flatMap((k) => {
    const [s, v] = whose(k);
    return s === scope && (vault == null || v === vault) ? read(k).map(item(v)) : [];
  });
}

/** Removes the captures that match, after they were offered. */
export function wipeCaptures(match: (scope: string, vault: string) => boolean, legacy: boolean): void {
  for (const k of keys(KEY)) if (match(...whose(k))) write(k, []);
  if (legacy) for (const k of keys(LEGACY)) write(k, []);
}

/** Boot: captures of an account that left without a sign-out (a tab closed)
 *  wait for it as long as its unsent notes do, then go. */
export function sweepCaptures(known: ReadonlySet<string>, now = Date.now()): void {
  for (const k of keys(KEY)) {
    if (known.has(whose(k)[0])) continue;
    const list = read(k);
    const rest = list.filter((p) => p.at > now - ORPHAN_DIRTY_RETENTION_MS);
    if (rest.length < list.length || !list.length) write(k, rest);
  }
  noteQueued();
}
