// Início → Recentes (HOME.md, owner decision 2026-12-03): the last notes
// opened on THIS device, across books. Per device and per account
// (server + username): never synced, never sent anywhere (LGPD: local
// only), and wiped when the account signs out of this device.
//
// Remembered accounts keep the list in localStorage; a "don't remember
// me" (tab-only) account keeps it in sessionStorage, like its books
// (books.svelte.ts), so a tab-only sign-in leaves no titles on disk.
//
// Pure helpers + storage glue. Loaded on demand (the book shell imports
// it when a note opens, sign-out when an account leaves), never eager.

import type { NoteViewKind } from '../note-kind.ts';
import { RECENTS_KEY } from '../account-traces.ts';
import { forgetCursor } from './home-cursor.ts';

/** Storage key prefix; the account key (`<server_url>#<username>`) follows. */
export { RECENTS_KEY };
/** Entries kept per account (the home shows the newest 12 overall). */
export const RECENTS_CAP = 30;
/** Entries the home shows. */
export const RECENTS_SHOWN = 12;

const TITLE_MAX = 200;
const ID_MAX = 512;
const KINDS: readonly NoteViewKind[] = ['markdown', 'kanban', 'canvas'];

export interface RecentEntry {
  vault: string;
  note: string;
  title: string;
  kind: NoteViewKind;
  /** ISO time the note was opened. */
  at: string;
}

/** A recent entry with the account it belongs to (merged lists). */
export interface RecentRow extends RecentEntry {
  account: string;
}

function str(v: unknown, max: number): string | null {
  return typeof v === 'string' && v.length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v) ? v : null;
}

/** Coerce stored JSON into valid entries (a corrupt blob degrades to []). */
export function sanitizeRecents(raw: unknown): RecentEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: RecentEntry[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const vault = str(o.vault, ID_MAX);
    const note = str(o.note, ID_MAX);
    const at = str(o.at, 40);
    if (!vault || !note || !at || !Number.isFinite(Date.parse(at))) continue;
    const k = vault + '\u0000' + note;
    if (seen.has(k)) continue;
    seen.add(k);
    const title = typeof o.title === 'string' ? o.title.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, TITLE_MAX) : '';
    const kind = (KINDS as readonly unknown[]).includes(o.kind) ? (o.kind as NoteViewKind) : 'markdown';
    out.push({ vault, note, title: title || note, kind, at });
    if (out.length >= RECENTS_CAP) break;
  }
  return out;
}

/** The list with `e` moved to the front (de-duplicated, capped). */
export function pushRecent(list: readonly RecentEntry[], e: RecentEntry, cap = RECENTS_CAP): RecentEntry[] {
  const rest = list.filter((x) => !(x.vault === e.vault && x.note === e.note));
  return [e, ...rest].slice(0, Math.max(0, cap));
}

/** Newest first across accounts, at most `n`, without notes whose book
 *  is gone from this device (`alive` = vault ids still listed). */
export function mergeRecents(lists: ReadonlyArray<{ account: string; entries: readonly RecentEntry[] }>, n = RECENTS_SHOWN, alive?: (vault: string, account: string) => boolean): RecentRow[] {
  const rows: RecentRow[] = [];
  for (const l of lists) for (const e of l.entries) if (!alive || alive(e.vault, l.account)) rows.push({ ...e, account: l.account });
  rows.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return rows.slice(0, Math.max(0, n));
}

/** Recentes filtered to one book (`vault` of the account `account`). */
export function recentsOfBook(rows: readonly RecentRow[], vault: string, account: string, n = RECENTS_SHOWN): RecentRow[] {
  const out: RecentRow[] = [];
  for (const r of rows) {
    if (r.vault !== vault || r.account !== account) continue;
    out.push(r);
    if (out.length >= n) break;
  }
  return out;
}

/** The Recentes filter's next value (`b`): "Todos os livros" (null) →
 *  each book id in `ids` → back to null. `dir` -1 walks backwards. An id
 *  no longer in `ids` restarts the cycle. */
export function cycleFilter(ids: readonly string[], cur: string | null, dir: 1 | -1 = 1): string | null {
  if (ids.length === 0) return null;
  const all = [null, ...ids];
  const i = Math.max(0, all.indexOf(cur));
  return all[(i + dir + all.length) % all.length];
}

// ---- storage ----------------------------------------------------------------------

function storage(name: 'localStorage' | 'sessionStorage'): Storage | null {
  try {
    return (globalThis as Record<string, unknown>)[name] as Storage | null ?? null;
  } catch {
    return null;
  }
}

/** Where an account's recents live: disk only for remembered accounts. */
export function recentsStore(remember: boolean): Storage | null {
  return storage(remember ? 'localStorage' : 'sessionStorage');
}

export function readRecents(account: string, store: Storage | null): RecentEntry[] {
  if (!store || !account) return [];
  try {
    const raw = store.getItem(RECENTS_KEY + account);
    return raw ? sanitizeRecents(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

/** Record that a note was opened. Storage errors are ignored (the home
 *  simply shows fewer recents). */
export function recordRecent(account: string, e: Omit<RecentEntry, 'at'> & { at?: string }, store: Storage | null): void {
  if (!store || !account || !e.vault || !e.note) return;
  const entry = sanitizeRecents([{ ...e, at: e.at ?? new Date().toISOString() }])[0];
  if (!entry) return;
  try {
    store.setItem(RECENTS_KEY + account, JSON.stringify(pushRecent(readRecents(account, store), entry)));
  } catch {
    /* quota / private mode */
  }
}

/** Sign-out (LGPD): the account's recents leave both storages. */
export function clearRecents(account: string, stores: ReadonlyArray<Storage | null> = [storage('localStorage'), storage('sessionStorage')]): void {
  // Início's remembered cursor names a note: it goes too.
  forgetCursor();
  for (const s of stores) {
    try {
      s?.removeItem(RECENTS_KEY + account);
    } catch {
      /* blocked storage */
    }
  }
}

/** A folder rule changed (SPEC-ENTERPRISE §8.8): the book's recents whose
 *  note is not in the resynced list go (a hidden note's title must not stay
 *  on Início). Other books' entries are untouched. Returns how many went. */
export function forgetRecents(account: string, vault: string, keep: Iterable<string>, stores: ReadonlyArray<Storage | null> = [storage('localStorage'), storage('sessionStorage')]): number {
  const ok = new Set(keep);
  let n = 0;
  for (const s of stores) {
    const list = readRecents(account, s);
    const next = list.filter((e) => e.vault !== vault || ok.has(e.note));
    if (next.length === list.length) continue;
    n += list.length - next.length;
    try {
      s?.setItem(RECENTS_KEY + account, JSON.stringify(next));
    } catch {
      /* blocked storage */
    }
  }
  // Início's remembered cursor may name a dropped note.
  if (n) forgetCursor();
  return n;
}

/** These notes are no longer shown to the account (CRDT-CLIENT-PROTOCOL
 *  §12.6.1): their titles leave Início. */
export function dropRecents(account: string, vault: string, notes: readonly string[]): void {
  const keep = [recentsStore(true), recentsStore(false)].flatMap((s) => readRecents(account, s)).filter((e) => e.vault === vault && !notes.includes(e.note));
  forgetRecents(account, vault, keep.map((e) => e.note));
}

/** Drop lists of accounts that are no longer on this device (a sign-out
 *  that happened in another tab, an account removed while offline). */
export function sweepRecents(keep: ReadonlySet<string>, stores: ReadonlyArray<Storage | null> = [storage('localStorage'), storage('sessionStorage')]): void {
  for (const s of stores) {
    if (!s) continue;
    try {
      const gone: string[] = [];
      for (let i = 0; i < s.length; i++) {
        const k = s.key(i);
        if (k && k.startsWith(RECENTS_KEY) && !keep.has(k.slice(RECENTS_KEY.length))) gone.push(k);
      }
      for (const k of gone) s.removeItem(k);
    } catch {
      /* blocked storage */
    }
  }
}
