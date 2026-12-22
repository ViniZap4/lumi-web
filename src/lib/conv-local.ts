// What a note's conversations keep on this device only (docs/SPEC-QUADRO-VIVO.md
// §10.2, §10.5, decision D4): the composer's draft (with its reply target),
// the read marker behind the new-activity dot, and the Pendente comments
// (written offline, sent on reconnect). All keyed by (server, account,
// book, note), never synced, and wiped with the offline replicas
// (sign-out, session.ended, vault.revoked, the boot sweep; LGPD) by
// lib/offline.svelte.ts. A book whose account scope is unknown keeps them
// in memory only (`scope` null): nothing lands under a shared key.

import { captureItems, captureScopes, legacyCaptures, noteQueued, wipeCaptures } from './projects2/pending.ts';
import { tabText } from './tab-text.ts';
import { ORPHAN_DIRTY_RETENTION_MS } from './offline-store.ts';
import { listKeys, readList, writeList } from './pending-list.ts';
import { claim, setUnowned, unowned } from './unowned.ts';

export { claim };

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
  /** When it was first sent. */
  at: number;
  /** The server refused it: the reason (kept until its author decides). */
  error?: string;
  /** Not refused: an equal one is there and may be this one. */
  maybe?: true;
  /** Its author read that and wants it sent. */
  sure?: true;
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

/** Unknown accounts, and what the storage refused (quota). */
const memory = new Map<string, string>();
const key = (prefix: string, scope: string | null, vault: string, note: string): string => `${prefix}${scope ?? '\u0000'}|${encodeURIComponent(vault)}|${encodeURIComponent(note)}`;

function get(scope: string | null, k: string): string | null {
  if (scope == null || memory.has(k)) return memory.get(k) ?? null;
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
  memory.delete(k);
  try {
    if (v == null) localStorage.removeItem(k);
    else {
      localStorage.setItem(k, v);
      claim(scope);
    }
  } catch {
    if (v != null) memory.set(k, v);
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
  const k = key(PENDING, scope, vault, note);
  return scope == null ? (JSON.parse(memory.get(k) ?? '[]') as PendingComment[]) : readList<PendingComment>(k);
}
/** Every change of a list ends here. False: it is in this tab only. */
function setPending(scope: string | null, vault: string, note: string, list: readonly PendingComment[]): boolean {
  const k = key(PENDING, scope, vault, note);
  let kept = false;
  if (scope == null) put(null, k, list.length ? JSON.stringify(list) : null);
  else {
    kept = writeList(k, list);
    claim(scope);
  }
  // An open conversation line reads it again.
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('lumi:comments', { detail: { vault } }));
  return kept;
}
export function addPending(scope: string | null, vault: string, note: string, p: PendingComment): boolean {
  return setPending(scope, vault, note, [...pendingOf(scope, vault, note), p]);
}
export function dropPending(scope: string | null, vault: string, note: string, k: string): void {
  setPending(scope, vault, note, pendingOf(scope, vault, note).filter((p) => p.key !== k));
}

/** Its author has to decide (`error`, `maybe`), or decided to send it. */
export function markPending(scope: string | null, vault: string, note: string, k: string, mark: Pick<PendingComment, 'error' | 'maybe' | 'sure'>): void {
  const list = pendingOf(scope, vault, note);
  // Wiped meanwhile (a sign-out): nothing to write back.
  if (list.some((p) => p.key === k)) setPending(scope, vault, note, list.map((p) => (p.key === k ? { key: p.key, op: p.op, args: p.args, at: p.at, ...mark } : p)));
}

/** Every stored key of a prefix in a scope: [vault, note]. */
function notesIn(prefix: string, scope: string | null): [string, string][] {
  const head = prefix + (scope ?? '\u0000') + '|';
  const keys = new Set([...memory.keys()].filter((k) => k.startsWith(head)));
  if (scope != null) for (const k of listKeys(head)) keys.add(k);
  return [...keys].map((k) => k.slice(head.length).split('|').map(decodeURIComponent) as [string, string]);
}

/** The Pendente comments of an account (a flush sends only these). */
export function pendingIn(scope: string | null, vault?: string): (PendingComment & { vault: string; note: string })[] {
  return notesIn(PENDING, scope)
    .filter(([v]) => vault == null || v === vault)
    .flatMap(([v, n]) => pendingOf(scope, v, n).map((p) => ({ ...p, vault: v, note: n })));
}

/** The account's server answers again: what waited goes, from any note. */
export async function sendWaiting(scope: string): Promise<void> {
  if (pendingIn(scope).some((p) => !p.error)) await (await import('./projects2/comments-client.ts')).flushAccountComments(scope);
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

/** [scope, vault] of a stored key: scope is `origin|user` (both
 *  URI-encoded), then the book and the note. */
function whose(k: string, prefixes = PREFIXES): [string, string] | null {
  const prefix = prefixes.find((p) => k.startsWith(p));
  if (!prefix) return null;
  const parts = k.slice(prefix.length).split('|');
  return [`${parts[0]}|${parts[1]}`, decodeURIComponent(parts[2] ?? '')];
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
      const own = whose(k, prefixes);
      if (own && match(...own)) localStorage.removeItem(k);
    }
  } catch {
    /* storage unavailable */
  }
  for (const k of [...memory.keys()]) {
    const own = whose(k, prefixes);
    if (own && (own[0].startsWith('\u0000') || match(...own))) memory.delete(k);
  }
  for (const k of [...tabText.keys()]) {
    const own = whose(k, prefixes);
    if (own && match(...own)) tabText.delete(k);
  }
}

export function wipeConvScope(scope: string): void {
  claim(scope);
  wipeWhere((s) => s === scope, true);
  wipeCaptures((s) => s === scope, true);
}
export function wipeConvVault(scope: string, vault: string): void {
  wipeWhere((s, v) => s === scope && v === vault, false);
  wipeCaptures((s, v) => s === scope && v === vault, false);
}
/** Read markers of gone books: they name notes and hold no text. */
export const forgetSeen = (gone: (scope: string, vault: string) => boolean): void => wipeWhere(gone, false, [SEEN]);

/** Boot: what accounts this tab does not know wrote. A sign-out took its
 *  own away already; these closed their tab or are signed in in another
 *  one, so the text waits as long as unsent notes do, counted from the
 *  first start that met it without them, and then goes. */
export function sweepConvLocal(known: ReadonlySet<string>, now = Date.now()): void {
  const met = unowned();
  const next: Record<string, number> = {};
  const gone = new Set<string>();
  try {
    const scopes = new Set(captureScopes());
    for (let i = 0; i < localStorage.length; i++) {
      const own = whose(localStorage.key(i) ?? '');
      if (own) scopes.add(own[0]);
    }
    for (const s of scopes) {
      if (known.has(s)) continue;
      // A clock set back starts the count again.
      const at = met[s] <= now ? met[s] : now;
      if (now - at >= ORPHAN_DIRTY_RETENTION_MS) gone.add(s);
      else next[s] = at;
    }
    setUnowned(next);
  } catch {
    /* storage unavailable: nothing is counted, nothing goes */
  }
  if (gone.size) {
    wipeWhere((s) => gone.has(s), false);
    wipeCaptures((s) => gone.has(s), false);
  }
  noteQueued();
}
