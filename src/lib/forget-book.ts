// What this browser keeps about a book, and how it goes (LGPD). A book is
// gone when its account signs out or the server ends its session, when its
// access is revoked, and when it leaves the list (another account that
// shows the same book may not read the same notes). lib/books.svelte.ts
// says so; a boot prune catches what a closed tab left behind.
//
// Two kinds of data stay on purpose: text not sent yet (dirty replicas,
// conflict copies, comment drafts, offline captures), which only
// lib/offline.svelte.ts drops, after offering it; and preferences that name
// no book. forget-book.test.ts lists every storage key of the app: a new
// one that is not classified there fails.
//
// Lazy: the shell only imports it when a book goes.

import { accounts } from './accounts.svelte.ts';
import { aiShell, AI_BANNER_DISMISS_KEY } from './ai-shell.svelte.ts';
import { ACTIVE_BOOK_KEY, books } from './books.svelte.ts';
import { accountKey, type Book } from './books-model.ts';
import { forgetSeen } from './conv-local.ts';
import { conversations } from './home/conversations.svelte.ts';
import { FOLLOWED_KEY } from './favicons-followed.ts';
import { clearRecents, forgetRecents, readRecents, RECENTS_KEY, sweepRecents } from './home/recents.ts';
import { APP_NAV_KEY, pruneStored, pruneStoredApp } from './nav/listed.ts';
import { offlineStore, scopeKey } from './offline-store.ts';
import { sweepUnowned } from './projects2/pending.ts';
import { paneCount, parsePaneState, pruneNotes } from './pane-tree.ts';

/** Is this book gone? `account` is null where a key does not say whose. */
type Gone = (vault: string, account: string | null) => boolean;

/** One key per book: `<prefix><vault>`. */
const PER_BOOK = ['lumi.lastNote.v1:', 'lumi.scroll.v1:', 'lumi.p2.projects:', 'lumi.p2.model:', 'lumi.project.last:', 'lumi.refpaths.offered:'];
/** One key per project view: `<prefix><vault>:<note path>`. */
const PER_VIEW = 'lumi:display:';
/** One key for all books: a map by vault. */
const MAPS = ['lumi.v2.bookcounts', 'lumi.v2.project.last'];
const PANES = 'lumi.panes.v1:';
/** The project Planejar opens next: a note path, whichever the book. */
const PLAN = 'lumi.project.plan';
const FIRED = 'lumi.reminders.fired';

function storages(): Storage[] {
  const out: Storage[] = [];
  for (const get of [() => localStorage, () => sessionStorage]) {
    try {
      const s = get();
      if (s) out.push(s);
    } catch {
      /* blocked storage */
    }
  }
  return out;
}

/** One broken value must not keep the others. */
function attempt(fn: () => void): void {
  try {
    fn();
  } catch {
    /* not ours, or blocked storage */
  }
}

/** A saved split layout without the panes of gone books. */
function pruneLayout(s: Storage, k: string, gone: Gone): void {
  if (gone(k.slice(PANES.length), null)) return s.removeItem(k);
  const o = JSON.parse(s.getItem(k) ?? 'null') as { state?: unknown } | null;
  const was = parsePaneState(o?.state);
  if (!was) return s.removeItem(k);
  const state = pruneNotes(was, (_note, v) => !(v && gone(v, null)));
  if (state === was) return;
  if (state && paneCount(state) > 1) s.setItem(k, JSON.stringify({ ...o, state }));
  else s.removeItem(k);
}

function forgetStored(gone: Gone): void {
  for (const s of storages()) {
    const keys = Array.from({ length: s.length }, (_, i) => s.key(i) ?? '');
    for (const k of keys)
      attempt(() => {
        const one = PER_BOOK.find((p) => k.startsWith(p));
        if (one) {
          if (gone(k.slice(one.length), null)) s.removeItem(k);
        } else if (k.startsWith(PER_VIEW)) {
          if (gone(k.slice(PER_VIEW.length).split(':')[0], null)) s.removeItem(k);
        } else if (k.startsWith(PANES)) pruneLayout(s, k, gone);
        else if (k.startsWith(RECENTS_KEY)) {
          const account = k.slice(RECENTS_KEY.length);
          for (const v of new Set(readRecents(account, s).map((e) => e.vault))) if (gone(v, account)) forgetRecents(account, v, [], [s]);
        } else if (k.startsWith(FOLLOWED_KEY)) {
          // Names sites, not books: goes with the account's last book here.
          const account = k.slice(FOLLOWED_KEY.length);
          if (books.stored.every((b) => books.accountKeyOf(b) !== account || gone(b.vault_id, account))) s.removeItem(k);
        } else if (MAPS.includes(k) || k === AI_BANNER_DISMISS_KEY) {
          const all = Object.entries(JSON.parse(s.getItem(k) ?? '{}') as Record<string, unknown>);
          const rest = all.filter(([v]) => !gone(v, null));
          if (rest.length < all.length) s.setItem(k, JSON.stringify(Object.fromEntries(rest)));
        }
      });
  }
  const vault = (v: string) => gone(v, null);
  pruneStored(vault);
  attempt(() => {
    // The app history names books by their id on this device.
    const here = new Set(books.stored.map((b) => b.id));
    if (sessionStorage.getItem(APP_NAV_KEY)) pruneStoredApp((id) => !here.has(id));
    if (!here.has(localStorage.getItem(ACTIVE_BOOK_KEY) ?? '')) localStorage.removeItem(ACTIVE_BOOK_KEY);
  });
  if (conversations.list.some((c) => gone(c.vault, c.account))) conversations.forget((c) => gone(c.vault, c.account));
  aiShell.dismissed = Object.fromEntries(Object.entries(aiShell.dismissed).filter(([v]) => !vault(v)));
}

/** The sites followed in these accounts. */
function forgetFollowed(left: (account: string) => boolean): void {
  for (const s of storages())
    attempt(() => {
      const keys = Array.from({ length: s.length }, (_, i) => s.key(i) ?? '');
      for (const k of keys) if (k.startsWith(FOLLOWED_KEY) && left(k.slice(FOLLOWED_KEY.length))) s.removeItem(k);
    });
}

/** Reminders already shown name their note by its title. */
async function forgetReminders(gone: Gone): Promise<void> {
  let any = false;
  attempt(() => (any = (JSON.parse(localStorage.getItem(FIRED) ?? '[]') as string[]).some((k) => gone(k.split('|')[0], null))));
  if (any) (await import('./dates/reminders.svelte.ts')).reminders.forget((v) => gone(v, null));
}

/** The offline store without the server's copies of gone books. Unsent text
 *  stays, its account still sends it; so does what is open right now. */
async function forgetClean(lost: (scope: string, vault: string) => boolean): Promise<void> {
  const db = await offlineStore.db();
  if (!db) return;
  await offlineStore.deleteWhere(db, (r) => {
    if (r.vaultID) return !r.dirty && !r.reason && !offlineStore.attached.has(r.id) && lost(r.scope, r.vaultID);
    const list: string = r.id.slice(r.scope.length + 1);
    return list.startsWith('notes:') && lost(r.scope, list.slice(6));
  });
  // The books' names, kept for the next start.
  for (const a of accounts.known) {
    if (!a.user_id) continue;
    const scope = scopeKey(a.server_url, a.user_id);
    const names = (await offlineStore.getCache<{ id: string }[]>(scope, 'vaults'))?.value;
    if (Array.isArray(names) && names.some((v) => lost(scope, v.id))) await offlineStore.putCache(scope, 'vaults', names.filter((v) => !lost(scope, v.id)));
  }
}

/** Copies in IndexedDB that hold nothing unsent: clean replicas, note
 *  lists, book names, reading positions, the issue index, read markers. */
async function forgetCopies(gone: Gone): Promise<void> {
  const owner = new Map(accounts.known.filter((a) => a.user_id).map((a) => [scopeKey(a.server_url, a.user_id), accountKey(a.server_url, a.username)]));
  const lost = (scope: string, vault: string): boolean => owner.has(scope) && gone(vault, owner.get(scope)!);
  forgetSeen(lost);
  await forgetClean(lost);
  const row = (r: { scope: string; vaultID: string }) => lost(r.scope, r.vaultID);
  await (await import('./reading/positions.ts')).positions.deleteWhere(row);
  await (await import('./projects2/index-store.ts')).issueIndex.deleteWhere(row);
}

async function forgetWhere(gone: Gone): Promise<void> {
  forgetStored(gone);
  await Promise.all([forgetReminders(gone), forgetCopies(gone)]);
}

type BookRef = Pick<Book, 'server_url' | 'account' | 'vault_id'>;

/** These books, each of its account, are gone from this browser. */
export async function forgetBooks(gone: readonly BookRef[]): Promise<void> {
  if (!gone.length) return;
  attempt(() => sessionStorage.removeItem(PLAN));
  await forgetWhere((v, a) => gone.some((b) => b.vault_id === v && (a == null || books.accountKeyOf(b) === a)));
}

/** An account left: its books, and what it kept of books not listed. */
export async function forgetAccount(account: string, gone: readonly BookRef[]): Promise<void> {
  // First what needs no waiting: the tab may close right after.
  clearRecents(account);
  forgetFollowed((a) => a === account);
  conversations.forget((c) => c.account === account);
  await forgetBooks(gone);
}

/** Boot: captures whose 14 days ended, recents of accounts that left, then
 *  the books that did. A tab that knows no account knows nothing about who
 *  left: another one may be in the middle of its work. */
export async function sweepBoot(): Promise<void> {
  sweepUnowned();
  if (accounts.unread || !accounts.known.length) return;
  const known = new Set(accounts.known.map((a) => accountKey(a.server_url, a.username)));
  sweepRecents(known);
  forgetFollowed((a) => !known.has(a));
  await pruneUnlisted();
}

/** Boot: what is stored of books that are not listed. Only on a list that
 *  was read whole: a failed read must not cost anybody their place. */
export async function pruneUnlisted(): Promise<void> {
  if (!books.complete) return;
  // Asked again for each row: a book may be added while this runs.
  await forgetWhere((v, a) => !books.stored.some((b) => b.vault_id === v && (a == null || books.accountKeyOf(b) === a)));
}
