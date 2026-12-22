// What a note's conversations keep on this device only (docs/SPEC-QUADRO-VIVO.md
// §10.2, §10.5, decision D4): the composer's draft (with its reply target),
// the read marker behind the new-activity dot, and the Pendente comments
// (written offline, sent on reconnect). All keyed by (server, account,
// book, note), never synced, and wiped with the offline replicas
// (sign-out, session.ended, vault.revoked, the boot sweep; LGPD) by
// lib/offline.svelte.ts. A book whose account scope is unknown keeps them
// in memory only (`scope` null): nothing lands under a shared key.

import { captureItems, captureScopes, noteQueued, wipeCaptures } from './projects2/pending.ts';
import { tabText } from './tab-text.ts';
import { ORPHAN_DIRTY_RETENTION_MS } from './offline-store.ts';
import { listKeys, readList, writeList } from './pending-list.ts';
import { since, type Mark, type Waiting } from './send-waiting.ts';
import { claim, setUnowned, unowned } from './unowned.ts';

export { claim };

export interface Draft {
  text: string;
  /** The thread a reply goes to (null: a new thread). */
  re: string | null;
}

/** A comment written offline: sent with its own idempotency key, only
 *  through the account it was written by. */
export interface PendingComment extends Waiting {
  op: 'comment.add' | 'comment.reply';
  args: { body: string; re?: string };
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
/** Which entry each comment just posted from here is (`takeID`). */
const IDS = 'lumi.conv.ids:';
const PREFIXES = [DRAFT, SEEN, PENDING, IDS];
/** First-wave keys, without an account: never sent, offered in the next
 *  sign-out export, then removed. */
const LEGACY_DRAFT = 'lumi.comments.draft:';
const LEGACY_PENDING = 'lumi.comments.pending';

/** Unknown accounts, and what the storage refused (quota). Text somebody
 *  wrote is in `tabText`, so closing the tab asks first; read markers and ids not. */
const memory = new Map<string, string>();
const held = (k: string): Map<string, string> => (k.startsWith(SEEN) || k.startsWith(IDS) ? memory : tabText);
const key = (prefix: string, scope: string | null, vault: string, note: string): string => `${prefix}${scope ?? '\u0000'}|${encodeURIComponent(vault)}|${encodeURIComponent(note)}`;

function get(scope: string | null, k: string): string | null {
  if (scope == null || held(k).has(k)) return held(k).get(k) ?? null;
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function put(scope: string | null, k: string, v: string | null): void {
  if (scope == null) {
    if (v == null) held(k).delete(k);
    else held(k).set(k, v);
    return;
  }
  held(k).delete(k);
  try {
    if (v == null) localStorage.removeItem(k);
    else {
      localStorage.setItem(k, v);
      claim(scope);
    }
  } catch {
    if (v != null) held(k).set(k, v);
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
  return scope == null ? (JSON.parse(tabText.get(k) ?? '[]') as PendingComment[]) : readList<PendingComment>(k);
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

export function markPending(scope: string | null, vault: string, note: string, k: string, mark: Mark): void {
  const list = pendingOf(scope, vault, note);
  // Wiped meanwhile (a sign-out): nothing to write back.
  if (list.some((p) => p.key === k)) setPending(scope, vault, note, list.map((p) => (p.key === k ? { ...p, ...mark } : p)));
}

interface OwnID {
  note: string;
  id: string;
  /** The entry it is. */
  key: string;
  at: number;
}
const IDS_KEEP_MS = 10 * 60_000;
/** The comments of a book known to be some entry's own. */
export function idsOf(scope: string, vault: string): OwnID[] {
  try {
    const v = JSON.parse(get(scope, key(IDS, scope, vault, '')) ?? '[]') as OwnID[];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
/** Comment `id` is the waiting entry `k`: no other entry may take it for
 *  itself, after a reload either. `at`: when it was written; kept while an
 *  entry from around then could ask (comment-arrived.ts). */
export function takeID(scope: string, vault: string, note: string, id: string, k: string, at = Date.now()): void {
  const waiting = pendingIn(scope, vault);
  // Wiped meanwhile (a sign-out): nothing to write back.
  if (!waiting.some((p) => p.key === k)) return;
  const now = Date.now();
  const near = (x: OwnID) => now - x.at < IDS_KEEP_MS || waiting.some((p) => p.note === x.note && Math.abs(since(p) - x.at) < IDS_KEEP_MS);
  put(scope, key(IDS, scope, vault, ''), JSON.stringify([...idsOf(scope, vault).filter(near), { note, id, key: k, at }]));
}

/** Every stored key of a prefix in a scope: [vault, note]. */
function notesIn(prefix: string, scope: string | null): [string, string][] {
  const head = prefix + (scope ?? '\u0000') + '|';
  return listKeys(head).map((k) => k.slice(head.length).split('|').map(decodeURIComponent) as [string, string]);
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
 *  comment drafts, Pendente comments (the first-wave leftovers too) and
 *  offline captures, offered in the sign-out export. */
export function convDrafts(scope: string, vault?: string): ConvItem[] {
  const out: ConvItem[] = [];
  for (const [v, n] of notesIn(DRAFT, scope)) {
    const d = draftOf(scope, v, n);
    if (d.text && (vault == null || v === vault)) out.push({ vaultID: v, noteID: n, text: d.text });
  }
  for (const p of pendingIn(scope, vault)) out.push({ vaultID: p.vault, noteID: p.note, text: p.args.body });
  out.push(...captureItems(scope, vault));
  if (vault == null) out.push(...legacyItems());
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
  for (const m of [memory, tabText])
    for (const k of [...m.keys()]) {
      const own = whose(k, prefixes);
      if (own && (own[0].startsWith('\u0000') || match(...own))) m.delete(k);
    }
}

/** How often this book's text was wiped here: whoever still shows some of
 *  it (an open composer) must not write it back. */
export const wipes = (scope: string | null, vault: string): number => (wiped.get(scope) ?? 0) + (wiped.get(`${scope}|${vault}`) ?? 0);
const wiped = new Map<string | null, number>();
const count = (k: string): void => void wiped.set(k, (wiped.get(k) ?? 0) + 1);

export function wipeConvScope(scope: string): void {
  count(scope);
  claim(scope);
  wipeWhere((s) => s === scope, true);
  wipeCaptures((s) => s === scope);
}
export function wipeConvVault(scope: string, vault: string): void {
  count(`${scope}|${vault}`);
  wipeWhere((s, v) => s === scope && v === vault, false);
  wipeCaptures((s, v) => s === scope && v === vault);
}
/** Read markers and ids of gone books: they name notes and hold no text. */
export const forgetSeen = (gone: (scope: string, vault: string) => boolean): void => wipeWhere(gone, false, [SEEN, IDS]);

/** Boot: what accounts this tab does not know wrote. A sign-out took its
 *  own away already; these closed their tab or are signed in in another
 *  one, so the text waits as long as unsent notes do, counted from the
 *  first start that met it without them, and then goes. `also`: scopes with
 *  unsent notes, counted with the rest. Answers which scopes are over. */
export function sweepConvLocal(known: ReadonlySet<string>, now = Date.now(), also: Iterable<string> = []): ReadonlySet<string> {
  const met = unowned();
  const next: Record<string, number> = {};
  const gone = new Set<string>();
  try {
    const scopes = new Set([...captureScopes(), ...also]);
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
    wipeCaptures((s) => gone.has(s));
  }
  noteQueued();
  return gone;
}
