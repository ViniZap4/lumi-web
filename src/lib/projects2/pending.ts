// Offline quick capture (SPEC-PROJECTS-V2 §6.1): on a bound book a capture
// line typed offline is kept as **Pendente** and sent as `issue.create`
// with its idempotency key when the connection is back. No file and no
// issue key exist until the server assigns one (no provisional names).
//
// Kept per account and book in localStorage (a handful of short lines), so
// only its author ever sends it. It is unsent text like any other: in the
// sign-out export, then wiped with the replicas (lib/conv-local.ts).
// Captures of before the account was kept are never sent: their author is
// unknown, and they may be somebody else's text. Only a project of their
// own book shows them, to export; they go after 14 days.

import { editorSettings } from '../editor-settings.svelte.ts';
import { offline } from '../offline.svelte.ts';
import { ORPHAN_DIRTY_RETENTION_MS } from '../offline-store.ts';
import { ulid } from '../ops-wire.ts';
import { listKeys, readList, writeList } from '../pending-list.ts';
import { going, leaves, type Mark, type Waiting } from '../send-waiting.ts';
import { tabText } from '../tab-text.ts';
import { claim } from '../unowned.ts';

export interface PendingCapture extends Waiting {
  /** The line as typed (shown while pending). */
  line: string;
  /** The `issue.create` arguments, resolved at capture time. */
  args: Record<string, unknown>;
  /** The link format of then: with another one it is not the same request. */
  link?: LinkFormat;
}
type LinkFormat = typeof editorSettings.value.linkFormat;
export type CaptureItem = { vaultID: string; noteID: string; title: string; text: string };

const KEY = 'lumi.p2.captures:';
/** Without an account (`<prefix><vault>`), until 0.4. */
const LEGACY = 'lumi.p2.pending:';

const keyOf = (scope: string, vault: string): string => `${KEY}${scope}|${encodeURIComponent(vault)}`;
const keys = listKeys;
const read = (k: string): PendingCapture[] => readList<PendingCapture>(k).filter((p) => typeof p.line === 'string');

function write(k: string, list: readonly PendingCapture[]): boolean {
  const kept = writeList(k, list);
  if (list.length && k.startsWith(KEY)) claim(whose(k)[0]);
  noteQueued();
  return kept;
}

/** [scope, vault] of a key: scope is `origin|user`, both URI-encoded. */
function whose(k: string): [string, string] {
  const [origin, user, vault] = k.slice(KEY.length).split('|');
  return [`${origin}|${user}`, decodeURIComponent(vault ?? '')];
}

/** The accounts with captures here. */
export const captureScopes = (): string[] => keys(KEY).map((k) => whose(k)[0]);
/** The same, for "edições a enviar". */
export function noteQueued(): void {
  offline.queued = captureScopes();
}

/** The ones to show: not one that is just being created. */
export const shownPending = (scope: string, vault: string): PendingCapture[] => loadPending(scope, vault).filter((p) => !going.has(p.key));
export const loadPending = (scope: string, vault: string): PendingCapture[] => read(keyOf(scope, vault));

/** False: it is in this tab only (the storage is full or blocked). */
export function addPending(scope: string, vault: string, p: PendingCapture): boolean {
  return write(keyOf(scope, vault), [...loadPending(scope, vault), p]);
}
export function dropPending(scope: string, vault: string, key: string): void {
  write(keyOf(scope, vault), loadPending(scope, vault).filter((p) => p.key !== key));
}
export function markPending(scope: string, vault: string, key: string, mark: Mark): void {
  const list = loadPending(scope, vault);
  // Wiped meanwhile (a sign-out): nothing to write back.
  if (list.some((p) => p.key === key)) write(keyOf(scope, vault), list.map((p) => (p.key === key ? { ...p, ...mark } : p)));
}

export function newPending(line: string, args: Record<string, unknown>): PendingCapture {
  return { key: ulid(), line, args, at: Date.now(), out: leaves(), link: editorSettings.value.linkFormat };
}

const item = (vaultID: string) => (p: PendingCapture): CaptureItem => ({ vaultID, noteID: p.key, title: p.line, text: p.line });

interface Unowned {
  /** When this version first saw them. */
  seen: number;
  list: PendingCapture[];
}
/** `{seen, list}`; before the first sweep, the bare list of old versions. */
function readUnowned(k: string): Unowned | null {
  try {
    const v = JSON.parse(localStorage.getItem(k) ?? 'null') as PendingCapture[] | Unowned | null;
    const list = (Array.isArray(v) ? v : (v?.list ?? [])).filter((p) => p && typeof p.key === 'string' && typeof p.line === 'string');
    const seen = Array.isArray(v) ? NaN : Number(v?.seen ?? NaN);
    return list.length ? { seen, list } : null;
  } catch {
    return null;
  }
}

/** The captures of a book whose author is unknown, and when they go. Only
 *  for a project of that book, to who can open it. */
export function unownedCaptures(vault: string, now = Date.now()): { items: CaptureItem[]; until: number } | null {
  const u = readUnowned(LEGACY + vault);
  if (!u) return null;
  const until = (Number.isFinite(u.seen) ? u.seen : now) + ORPHAN_DIRTY_RETENTION_MS;
  return until > now ? { items: u.list.map(item(vault)), until } : null;
}
export function dropUnowned(vault: string): void {
  try {
    localStorage.removeItem(LEGACY + vault);
  } catch {
    /* storage unavailable */
  }
  noteQueued();
}

/** Starts their 14 days the first time this version sees them, and ends
 *  them. Nothing else deletes them: no sign-out, no book off the list. */
export function sweepUnowned(now = Date.now()): void {
  for (const k of keys(LEGACY)) {
    try {
      const u = readUnowned(k);
      if (!u || now - u.seen >= ORPHAN_DIRTY_RETENTION_MS) localStorage.removeItem(k);
      // A clock set back must not keep them for longer.
      else if (!(u.seen <= now)) localStorage.setItem(k, JSON.stringify({ seen: now, list: u.list }));
    } catch {
      /* storage unavailable */
    }
  }
}

/** An account's unsent captures (of one book), for an export. */
export function captureItems(scope: string, vault?: string): CaptureItem[] {
  return keys(KEY).flatMap((k) => {
    const [s, v] = whose(k);
    return s === scope && (vault == null || v === vault) ? read(k).map(item(v)) : [];
  });
}

/** Removes the captures that match, after they were offered; not `stored`:
 *  only those this tab alone has. */
export function wipeCaptures(match: (scope: string, vault: string) => boolean, stored = true): void {
  for (const k of keys(KEY)) if (match(...whose(k))) stored ? write(k, []) : tabText.delete(k);
  noteQueued();
}
