// What a note's conversations keep on this device only (docs/SPEC-QUADRO-VIVO.md
// §10.2, §10.5, decision D4): the composer's draft (with its reply target),
// the read marker behind the new-activity dot, and the Pendente comments
// (written offline, sent on reconnect). All keyed by (server, account,
// book, note), never synced, and wiped with the offline replicas
// (sign-out, session.ended, vault.revoked, the boot sweep; LGPD) by
// lib/offline.svelte.ts. A book whose account scope is unknown keeps them
// in memory only (`scope` null): nothing lands under a shared key.

import { captureItems, legacyCaptures, sweepCaptures, wipeCaptures } from './projects2/pending.ts';

export interface Draft {
  text: string;
  /** The thread a reply goes to (null: a new thread). */
  re: string | null;
}

/** A comment written offline: sent with its own idempotency key, only
 *  through the account it was written by. */
export interface PendingComment {
  key: string;
  op: 'comment.add' | 'comment.reply';
  args: { body: string; re?: string };
  at: number;
}

/** A note's local item, with where it belongs (exports, flushes). */
export interface ConvItem {
  vaultID: string;
  noteID: string;
  title?: string;
  text: string;
}

const DRAFT = 'lumi.conv.draft:';
const SEEN = 'lumi.conv.seen:';
const PENDING = 'lumi.conv.pending:';
const PREFIXES = [DRAFT, SEEN, PENDING];
/** First-wave keys, without an account: never sent, offered in the next
 *  sign-out export, then removed. */
const LEGACY_DRAFT = 'lumi.comments.draft:';
const LEGACY_PENDING = 'lumi.comments.pending';

const memory = new Map<string, string>();
const key = (prefix: string, scope: string | null, vault: string, note: string): string => `${prefix}${scope ?? '\u0000'}|${encodeURIComponent(vault)}|${encodeURIComponent(note)}`;

function get(scope: string | null, k: string): string | null {
  if (scope == null) return memory.get(k) ?? null;
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function put(scope: string | null, k: string, v: string | null): void {
  if (scope == null) {
    if (v == null) memory.delete(k);
    else memory.set(k, v);
    return;
  }
  try {
    if (v == null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    /* storage unavailable */
  }
}

export function draftOf(scope: string | null, vault: string, note: string): Draft {
  try {
    const d = JSON.parse(get(scope, key(DRAFT, scope, vault, note)) ?? 'null') as Partial<Draft> | null;
    return { text: typeof d?.text === 'string' ? d.text : '', re: typeof d?.re === 'string' ? d.re : null };
  } catch {
    return { text: '', re: null };
  }
}
/** An empty draft is no draft. */
export function saveDraft(scope: string | null, vault: string, note: string, d: Draft): void {
  put(scope, key(DRAFT, scope, vault, note), d.text.trim() ? JSON.stringify(d) : null);
}

/** `YYYY-MM-DD HH:MM` (book wall clock) of the last time the sheet opened
 *  here; null = never. */
export function seenOf(scope: string | null, vault: string, note: string): string | null {
  return get(scope, key(SEEN, scope, vault, note));
}
export function markSeen(scope: string | null, vault: string, note: string, wall: string): void {
  put(scope, key(SEEN, scope, vault, note), wall);
}

export function pendingOf(scope: string | null, vault: string, note: string): PendingComment[] {
  try {
    const v = JSON.parse(get(scope, key(PENDING, scope, vault, note)) ?? '[]');
    return Array.isArray(v) ? (v as PendingComment[]) : [];
  } catch {
    return [];
  }
}
export function addPending(scope: string | null, vault: string, note: string, p: PendingComment): void {
  put(scope, key(PENDING, scope, vault, note), JSON.stringify([...pendingOf(scope, vault, note), p]));
}
export function dropPending(scope: string | null, vault: string, note: string, k: string): void {
  const rest = pendingOf(scope, vault, note).filter((p) => p.key !== k);
  put(scope, key(PENDING, scope, vault, note), rest.length ? JSON.stringify(rest) : null);
}

/** Every stored key of a prefix in a scope: [vault, note]. */
function notesIn(prefix: string, scope: string | null): [string, string][] {
  const head = prefix + (scope ?? '\u0000') + '|';
  let keys: string[] = [];
  if (scope == null) keys = [...memory.keys()];
  else
    try {
      for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i) ?? '');
    } catch {
      /* storage unavailable */
    }
  return keys.filter((k) => k.startsWith(head)).map((k) => k.slice(head.length).split('|').map(decodeURIComponent) as [string, string]);
}

/** The Pendente comments of an account (a flush sends only these). */
export function pendingIn(scope: string | null, vault?: string): (PendingComment & { vault: string; note: string })[] {
  return notesIn(PENDING, scope)
    .filter(([v]) => vault == null || v === vault)
    .flatMap(([v, n]) => pendingOf(scope, v, n).map((p) => ({ ...p, vault: v, note: n })));
}

/** First-wave text with no account (drafts, the global Pendente queue):
 *  offered in an export, never sent. */
function legacyItems(): ConvItem[] {
  const out: ConvItem[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) ?? '';
      if (k.startsWith(LEGACY_DRAFT)) {
        const text = localStorage.getItem(k) ?? '';
        if (text.trim()) out.push({ vaultID: '', noteID: k.slice(LEGACY_DRAFT.length), text });
      }
    }
    const q = JSON.parse(localStorage.getItem(LEGACY_PENDING) ?? '[]') as { vault?: string; note?: string; args?: { body?: string } }[];
    if (Array.isArray(q)) for (const p of q) if (p?.args?.body) out.push({ vaultID: p.vault ?? '', noteID: p.note ?? '', text: p.args.body });
  } catch {
    /* storage unavailable or not JSON */
  }
  return out;
}

/** What an account typed and the server does not have, apart from notes:
 *  comment drafts, Pendente comments and offline captures (the first-wave
 *  leftovers too), offered in the sign-out export. */
export function convDrafts(scope: string, vault?: string): ConvItem[] {
  const out: ConvItem[] = [];
  for (const [v, n] of notesIn(DRAFT, scope)) {
    const d = draftOf(scope, v, n);
    if (d.text && (vault == null || v === vault)) out.push({ vaultID: v, noteID: n, text: d.text });
  }
  for (const p of pendingIn(scope, vault)) out.push({ vaultID: p.vault, noteID: p.note, text: p.args.body });
  out.push(...captureItems(scope, vault));
  if (vault == null) out.push(...legacyItems(), ...legacyCaptures());
  return out;
}

/** Removes every draft, marker and Pendente comment whose scope (and
 *  book) match; the first-wave keys go with any account wipe. */
function wipeWhere(match: (scope: string, vault: string) => boolean, legacy: boolean, prefixes = PREFIXES): void {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i) ?? '';
      if (legacy && (k.startsWith(LEGACY_DRAFT) || k === LEGACY_PENDING)) {
        localStorage.removeItem(k);
        continue;
      }
      const prefix = prefixes.find((p) => k.startsWith(p));
      if (!prefix) continue;
      const parts = k.slice(prefix.length).split('|');
      // scope is `origin|user` (both URI-encoded), then the book and the note.
      if (match(`${parts[0]}|${parts[1]}`, decodeURIComponent(parts[2] ?? ''))) localStorage.removeItem(k);
    }
  } catch {
    /* storage unavailable */
  }
  for (const k of [...memory.keys()]) if (prefixes.some((p) => k.startsWith(p))) memory.delete(k);
}

export function wipeConvScope(scope: string): void {
  wipeWhere((s) => s === scope, true);
  wipeCaptures((s) => s === scope, true);
}
export function wipeConvVault(scope: string, vault: string): void {
  wipeWhere((s, v) => s === scope && v === vault, false);
  wipeCaptures((s, v) => s === scope && v === vault, false);
}
/** Read markers of gone books: they name notes and hold no text. */
export const forgetSeen = (gone: (scope: string, vault: string) => boolean): void => wipeWhere(gone, false, [SEEN]);
/** Boot: what belongs to accounts that left the device. */
export function sweepConvLocal(known: ReadonlySet<string>): void {
  wipeWhere((s) => !known.has(s), false);
  sweepCaptures(known);
}
