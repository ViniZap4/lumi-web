// @vitest-environment jsdom
//
// LGPD: what this browser keeps about a book goes with the book
// (lib/forget-book.ts). The first test lists every storage key of the app:
// a new one has to be classified here, and one that carries a book is
// checked to be cleaned.

import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wipeAll } from '../test/wipe-all.ts';
import { flushSync } from 'svelte';
import { accounts } from './accounts.svelte.ts';
import { AI_BANNER_DISMISS_KEY } from './ai-shell.svelte.ts';
import { BooksStore, books } from './books.svelte.ts';
import { saveDraft, seenOf, markSeen, draftOf } from './conv-local.ts';
import { reminders } from './dates/reminders.svelte.ts';
import { forgetAccount, forgetBooks, pruneUnlisted, sweepBoot } from './forget-book.ts';
import { conversations } from './home/conversations.svelte.ts';
import { offline } from './offline.svelte.ts';
import { offlineStore, scopeKey } from './offline-store.ts';
import { single, splitPane } from './pane-tree.ts';
import { addPending, loadPending, newPending } from './projects2/pending.ts';
import { issueIndex } from './projects2/index-store.ts';
import { positions } from './reading/positions.ts';
import { MemoryStore } from './storage.ts';
import { SyncCoordinator } from './sync.svelte.ts';
import { NAMES, unclassified } from '../test/storage-keys.ts';

const T = '2026-01-01T00:00:00Z';
const ANA = 'https://a.example#ana';
const BIA = 'https://b.example#bia';
const SA = scopeKey('https://a.example', 'u-ana');
const SB = scopeKey('https://b.example', 'u-bia');

/** Databases: `lumi` is the list itself; the others are checked below. */
const DATABASES = ['./offline-store.ts', './projects2/index-store.ts', './reading/positions.ts', './storage.ts'];

const sources = import.meta.glob(['../**/*.ts', '../**/*.svelte', '../../public/*.js', '../../index.html', '!../**/*.test.ts', '!../test/**'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** A split of the book's own note and one of the book `other`. */
const panes = (note: string, other: string) => {
  const s = single(note, 'p1');
  return JSON.stringify({ v: 1, state: splitPane(s, 'p1', 'row', 'n-other', 'p2', false, other), primary: 'p1' });
};

/** Something under every `book` key, for the vault `v` of `account`. */
function seed(v: string, account: string, scope: string): void {
  const nav = { entries: [{ key: `${v}/n`, title: `t-${v}`, data: { vault: v, note: 'n', tab: null, app: null } }], index: 0 };
  const map = (k: string, val: unknown) => localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) ?? '{}'), [v]: val }));
  for (const k of ['lumi.lastNote.v1:', 'lumi.scroll.v1:', 'lumi.p2.model:', 'lumi.p2.projects:', 'lumi.project.last:', 'lumi.refpaths.offered:']) localStorage.setItem(k + v, `"t-${v}"`);
  localStorage.setItem(`lumi:display:${v}:P/project.md`, 'board');
  localStorage.setItem('lumi.panes.v1:' + v, panes('n', v));
  map('lumi.v2.bookcounts', 3);
  map('lumi.v2.project.last', `t-${v}`);
  localStorage.setItem('lumi.recents.v1:' + account, JSON.stringify([{ vault: v, note: 'n', title: `t-${v}`, kind: 'markdown', at: T }]));
  conversations.list = [...conversations.list, { account, vault: v, note: 'n', thread: 'c', at: T, unread: true, why: 'mine' }];
  conversations.markRead(v, 'n');
  localStorage.setItem('lumi.reminders.fired', JSON.stringify([...JSON.parse(localStorage.getItem('lumi.reminders.fired') ?? '[]'), `${v}|n|task|t-${v}|${T}`]));
  localStorage.setItem('lumi.activeBook', v);
  markSeen(scope, v, 'n', T);
  localStorage.setItem(`lumi.conv.ids:${scope}|${v}|`, JSON.stringify([{ note: `n-${v}`, id: 'c1', key: 'k', at: 1 }]));
  sessionStorage.setItem('lumi.nav.v1:' + v, JSON.stringify(nav));
  sessionStorage.setItem('lumi.nav.app.v1', JSON.stringify({ entries: [{ key: 'book:' + v, title: `t-${v}`, data: { kind: 'book', ref: v } }], index: 0 }));
  sessionStorage.setItem('lumi.project.plan', `t-${v}`);
  sessionStorage.setItem(AI_BANNER_DISMISS_KEY, JSON.stringify({ [v]: 'x' }));
}
/** What both storages hold, apart from the list of books and accounts. */
const all = (): [string, string][] =>
  [localStorage, sessionStorage]
    .flatMap((s) => Array.from({ length: s.length }, (_, i) => [s.key(i)!, s.getItem(s.key(i)!)!] as [string, string]))
    .filter(([k]) => NAMES[k] !== 'list');
/** Keys that still name `v`. */
const naming = (v: string) => all().filter(([k, x]) => (k + x).includes(v)).map(([k]) => k);

const signIn = async (who: 'ana' | 'bia', ...vs: string[]) => {
  const server_url = who === 'ana' ? 'https://a.example' : 'https://b.example';
  await accounts.add({ server_url, username: who, user_id: 'u-' + who, display_name: who, added_at: T, expires_at: null, remember: false }, 'tk');
  offline.allowAccount({ server_url, user_id: 'u-' + who } as never);
  for (const id of vs) books.addCreated({ id, name: id, slug: id, created_by: who, created_at: '', owner_user_id: who }, `${server_url}#${who}`);
};
const replica = (origin: string, userID: string, vaultID: string, noteID: string, dirty: boolean) =>
  offlineStore.saveReplica({ origin, userID, vaultID, noteID }, { merge: () => ({ state: new Uint8Array([1]), text: `t-${vaultID}`, dirty }), localClients: [1] });

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  conversations.list = [];
  await signIn('ana', 'v-ana', 'v-ana2');
  await signIn('bia', 'v-bia');
});
afterEach(async () => {
  books.clear();
  for (const a of [...accounts.list]) await accounts.forget(a.key);
  await wipeAll(offlineStore);
  await new Promise((r) => setTimeout(r, 20));
  vi.restoreAllMocks();
});

describe('every key is known', () => {
  it('a storage key or database that is not classified fails: add it above, and its cleanup to forget-book.ts when it names a book', () => {
    const found = new Set<string>();
    for (const [path, text] of Object.entries(sources)) {
      if (path.endsWith('registry.gen.ts')) continue;
      for (const m of text.matchAll(/['"`](lumi[.:][A-Za-z][\w.:-]*)/g)) found.add(m[1]);
      // A key with another name would escape this list.
      for (const m of text.matchAll(/(?:local|session)Storage\??\.setItem\(\s*(['"`])(?!lumi[.:])/g)) found.add(`${path}: ${m[0]}`);
    }
    expect([...found].filter((k) => !(k in NAMES))).toEqual([]);
    expect(Object.keys(NAMES).filter((k) => !found.has(k))).toEqual([]);
    expect(Object.keys(sources).filter((p) => /\bIDBFactory\b/.test(sources[p])).map((p) => p.replace('../lib/', './')).sort()).toEqual(DATABASES);
  });

  it('a key written under any other name fails the test that wrote it (src/test/setup.ts)', () => {
    expect(['lumi.v2.theme', 'lumi.p2.captures:x|y|v', 'lumi.v2.theme-file.mine'].filter(unclassified)).toEqual([]);
    expect(['lumi.new', 'lumi.v2.themes', 'other'].filter(unclassified)).toEqual(['lumi.new', 'lumi.v2.themes', 'other']);
  });

  it('the seed below covers each key that carries a book', () => {
    seed('v-ana', ANA, SA);
    const keys = naming('v-ana');
    expect(Object.keys(NAMES).filter((k) => NAMES[k] === 'book' && !keys.some((x) => x.startsWith(k)))).toEqual([]);
  });
});

describe('a book that is gone', () => {
  it('leaves nothing under any key; the other books and the preferences stay', async () => {
    seed('v-ana', ANA, SA);
    localStorage.setItem('lumi.activeBook', 'v-bia');
    seed('v-bia', BIA, SB);
    localStorage.setItem('lumi.panes.v1:v-ana2', panes('n', 'v-ana'));
    localStorage.setItem('lumi.panes.v1:v-bia', panes('n', 'v-bia'));
    localStorage.setItem('lumi.calendar.mode', 'week');
    const bia = naming('v-bia').filter((k) => k !== 'lumi.project.plan').sort();
    books.removeFromList(books.bookForVault('v-ana')!.id);
    await vi.waitFor(() => expect(naming('v-ana')).toEqual([]));
    expect(naming('v-bia').sort()).toEqual(bia);
    expect(localStorage.getItem('lumi.calendar.mode')).toBe('week');
    expect(JSON.stringify(conversations.list)).not.toContain('v-ana');
    // A reminder that fires later must not write the old ones back.
    reminders['fired'].forEach((k) => expect(k).not.toContain('v-ana'));
  });

  it('IndexedDB: the copies go, the unsent text stays for its account', async () => {
    const at = { anchor: {}, mode: 'focus', wpm: 1, at: 1 } as never;
    for (const [o, u, v] of [['https://a.example', 'u-ana', 'v-ana'], ['https://b.example', 'u-bia', 'v-bia']] as const) {
      await replica(o, u, v, 'clean', false);
      await replica(o, u, v, 'dirty', true);
      await offlineStore.putCache(scopeKey(o, u), 'notes:' + v, [{ id: 'clean', title: 't' }]);
      await offlineStore.putCache(scopeKey(o, u), 'vaults', [{ id: v, name: 't' }, { id: 'kept', name: 'k' }]);
      await positions.save({ origin: o, userID: u, vaultID: v, noteID: 'n' }, at);
      await issueIndex.apply(scopeKey(o, u), v, { rows: [{ path: 'I/1.md', key: 'L-1', title: 't' } as never], head: 1 });
    }
    await offlineStore.addConflict({ scope: SA, vaultID: 'v-ana', noteID: 'c', text: 'meu', reason: 'deleted' } as never);
    saveDraft(SA, 'v-ana', 'n', { text: 'rascunho', re: null });
    await forgetBooks([books.bookForVault('v-ana')!]);
    expect((await offlineStore.listReplicas(SA)).map((r) => r.noteID)).toEqual(['dirty']);
    expect(await offlineStore.listConflicts(SA)).toHaveLength(1);
    expect(draftOf(SA, 'v-ana', 'n').text).toBe('rascunho');
    expect(await offlineStore.getCache(SA, 'notes:v-ana')).toBeNull();
    expect((await offlineStore.getCache<{ id: string }[]>(SA, 'vaults'))!.value.map((v) => v.id)).toEqual(['kept']);
    expect(await positions.load({ origin: 'https://a.example', userID: 'u-ana', vaultID: 'v-ana', noteID: 'n' })).toBeNull();
    expect(await issueIndex.load(SA, 'v-ana')).toBeNull();
    // Another account's copies are not touched.
    expect(await offlineStore.listReplicas(SB)).toHaveLength(2);
    expect(await offlineStore.getCache(SB, 'notes:v-bia')).not.toBeNull();
    expect(await positions.load({ origin: 'https://b.example', userID: 'u-bia', vaultID: 'v-bia', noteID: 'n' })).not.toBeNull();
    expect(await issueIndex.load(SB, 'v-bia')).not.toBeNull();
  });

  it('coming back through a second account starts clean', async () => {
    seed('v-ana', ANA, SA);
    books.switchServer(books.bookForVault('v-ana')!.id, { server_url: 'https://b.example', account: 'bia', federation_role: null });
    expect(books.accountKeyOf(books.bookForVault('v-ana')!)).toBe(BIA);
    // Its id is listed again: only the app history and the active book may name it.
    await vi.waitFor(() => expect(naming('v-ana').sort()).toEqual(['lumi.activeBook', 'lumi.nav.app.v1']));
  });

  it('revoked, by an event or by a list the server answered', async () => {
    seed('v-ana', ANA, SA);
    seed('v-ana2', ANA, SA);
    books.markRevoked('v-ana', ANA, 'removed');
    await vi.waitFor(() => expect(localStorage.getItem('lumi.lastNote.v1:v-ana')).toBeNull());
    expect(localStorage.getItem('lumi.lastNote.v1:v-ana2')).not.toBeNull();
    vi.spyOn(accounts.client(ANA), 'listVaults').mockResolvedValue([]);
    await books.refreshAccount(ANA);
    await vi.waitFor(() => expect(localStorage.getItem('lumi.lastNote.v1:v-ana2')).toBeNull());
  });

  it('an account signed out: its books, its recents and its conversations', async () => {
    seed('v-ana', ANA, SA);
    seed('old', ANA, SA); // not listed any more
    localStorage.setItem('lumi.recents.v1:' + ANA, JSON.stringify([{ vault: 'old', note: 'n', title: 'x', kind: 'markdown', at: T }]));
    await forgetAccount(ANA, [books.bookForVault('v-ana')!]);
    expect(localStorage.getItem('lumi.recents.v1:' + ANA)).toBeNull();
    expect(conversations.list).toEqual([]);
  });
});

describe('session.ended and an expired session, with two accounts', () => {
  const start = () => {
    const sync = new SyncCoordinator({ headless: true, feedFactory: () => ({ start() {}, stop() {}, retry() {} }) as never });
    sync.start();
    return sync;
  };

  it('session.ended drops what is kept of that account only; the books stay listed', async () => {
    const sync = start();
    seed('v-ana', ANA, SA);
    seed('v-ana2', ANA, SA);
    seed('v-bia', BIA, SB);
    await sync.onEvent(ANA, { type: 'session.ended', reason: 'revoked' } as never);
    await vi.waitFor(() => expect(naming('v-ana')).toEqual([]));
    expect(localStorage.getItem('lumi.lastNote.v1:v-bia')).not.toBeNull();
    expect(books.list.map((b) => b.vault_id).sort()).toEqual(['v-ana', 'v-ana2', 'v-bia']);
    expect(books.isGone('v-ana')).toBe(true);
    expect(books.isGone('v-bia')).toBe(false);
    // Signed in again: recorded again.
    await signIn('ana');
    vi.spyOn(accounts.client(ANA), 'listVaults').mockResolvedValue([{ id: 'v-ana', name: 'v-ana' }, { id: 'v-ana2', name: 'v-ana2' }] as never);
    await books.refreshAccount(ANA);
    expect(books.isGone('v-ana')).toBe(false);
    sync.stop();
  });

  const lists = (...ids: string[]) => ids.map((id) => ({ id, name: id })) as never;

  it('signed in again while the clean-up runs: nothing is recorded until it is over', async () => {
    const slow = Promise.withResolvers<void>();
    vi.spyOn(books as unknown as { forget: () => Promise<void> }, 'forget').mockReturnValue(slow.promise);
    books.endAccount(ANA);
    await signIn('ana');
    vi.spyOn(accounts.client(ANA), 'listVaults').mockResolvedValue(lists('v-ana', 'v-ana2'));
    await books.refreshAccount(ANA);
    await new Promise((r) => setTimeout(r, 20));
    expect(books.isGone('v-ana')).toBe(true);
    slow.resolve();
    await vi.waitFor(() => expect(books.isGone('v-ana')).toBe(false));
  });

  it('ended again before the first clean-up is over: the first one does not lift the second', async () => {
    const [first, second] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    vi.spyOn(books as unknown as { forget: () => Promise<void> }, 'forget').mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    books.endAccount(ANA);
    vi.spyOn(accounts.client(ANA), 'listVaults').mockResolvedValue(lists('v-ana', 'v-ana2'));
    await books.refreshAccount(ANA);
    books.endAccount(ANA);
    first.resolve();
    second.resolve();
    await new Promise((r) => setTimeout(r, 20));
    expect(books.isGone('v-ana')).toBe(true);
  });

  it('a list that arrives after the session ended is not taken', async () => {
    const answer = Promise.withResolvers<never>();
    vi.spyOn(accounts.client(ANA), 'listVaults').mockReturnValue(answer.promise);
    const asked = books.refreshAccount(ANA);
    books.endAccount(ANA);
    accounts.markNeedsLogin(ANA, 'encerrada');
    answer.resolve(lists('v-ana', 'v-ana2', 'v-new'));
    await asked;
    await new Promise((r) => setTimeout(r, 20));
    expect(books.isGone('v-ana')).toBe(true);
    expect(books.bookForVault('v-new')).toBeFalsy();
  });

  it('an ordinary 401 drops nothing', async () => {
    const sync = start();
    seed('v-ana', ANA, SA);
    const was = all();
    accounts.markNeedsLogin(ANA, 'expirou');
    await new Promise((r) => setTimeout(r, 100));
    expect(all()).toEqual(was);
    expect(books.isGone('v-ana')).toBe(false);
    sync.stop();
  });
});

describe('boot', () => {
  it('entries of books that are not listed go; listed ones stay', async () => {
    seed('v-gone', ANA, SA);
    seed('v-ana', ANA, SA);
    localStorage.setItem('lumi.recents.v1:' + ANA, JSON.stringify(['v-gone', 'v-ana'].map((vault) => ({ vault, note: 'n', title: 't-' + vault, kind: 'markdown', at: T }))));
    await replica('https://a.example', 'u-ana', 'v-gone', 'clean', false);
    await replica('https://a.example', 'u-ana', 'v-ana', 'clean', false);
    books.complete = true;
    await pruneUnlisted();
    books.complete = false;
    expect(naming('v-gone')).toEqual([]);
    expect(localStorage.getItem('lumi.lastNote.v1:v-ana')).not.toBeNull();
    expect(localStorage.getItem('lumi.recents.v1:' + ANA)).toContain('v-ana');
    expect((await offlineStore.listReplicas(SA)).map((r) => r.vaultID)).toEqual(['v-ana']);
  });

  it('a list that could not be read whole prunes nothing', async () => {
    const reg = { list: [], known: [{ server_url: 'https://a.example', username: 'ana' }], get: () => null } as never;
    const make = (durable: MemoryStore, tab: string | null = null) =>
      new BooksStore({ accounts: reg, durable, local: null, offline: null, tab: { getItem: () => tab, setItem() {}, removeItem() {} } as never });
    const row = { id: 'v', vault_id: 'v', kind: 'bound', name: 'v', server_url: 'https://a.example', account: 'ana', sort: 1, added_at: T, last_opened_at: null };
    const full = new MemoryStore();
    await full.put('books', 'v', row);
    const broken = new MemoryStore();
    broken.getAll = async () => Promise.reject(new Error('blocked'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const complete = async (b: BooksStore) => (await b.init(), b.complete);
    expect(await complete(make(full))).toBe(true);
    expect(await complete(make(broken))).toBe(false);
    expect(await complete(make(broken, JSON.stringify([row])))).toBe(false);
    expect(await complete(make(full, '[{'))).toBe(false);
    // Accounts here and not one row: the rows were never written.
    expect(await complete(make(new MemoryStore()))).toBe(false);

    seed('v-gone', ANA, SA);
    const was = all();
    books.complete = false;
    await pruneUnlisted();
    expect(all()).toEqual(was);
  });

  it('a tab without accounts, or that could not read them, prunes nothing: another tab may have them', async () => {
    const T1 = { list: [], known: [], unread: false, get: () => null };
    const row = { id: 'v', vault_id: 'v', kind: 'bound', name: 'v', server_url: 'https://a.example', account: 'ana', sort: 1, added_at: T, last_opened_at: null };
    const durable = new MemoryStore();
    await durable.put('books', 'v', row);
    const init = async (reg: object) => {
      const b = new BooksStore({ accounts: reg as never, durable, local: null, offline: null, tab: null });
      await b.init();
      return b.complete;
    };
    const known = [{ server_url: 'https://a.example', username: 'ana' }];
    expect(await init({ ...T1, known })).toBe(true);
    expect(await init(T1)).toBe(false);
    expect(await init({ ...T1, known, unread: true })).toBe(false);

    seed('v-gone', ANA, SA);
    localStorage.setItem('lumi.recents.v1:' + ANA, JSON.stringify([{ vault: 'v-gone', note: 'n', title: 'x', kind: 'markdown', at: T }]));
    const was = all();
    books.complete = true;
    const nobody = vi.spyOn(accounts, 'known', 'get').mockReturnValue([]);
    await sweepBoot();
    expect(all()).toEqual(was);
    nobody.mockRestore();
    accounts.unread = true;
    await sweepBoot();
    expect(all()).toEqual(was);
    accounts.unread = false;
    await sweepBoot();
    books.complete = false;
    expect(naming('v-gone')).toEqual(['lumi.project.plan']); // this tab's plan, not a start's to take
  });

  it('a refresh that fails (offline) revokes and prunes nothing', async () => {
    seed('v-ana', ANA, SA);
    const was = all();
    vi.spyOn(accounts.client(ANA), 'listVaults').mockRejectedValue(new TypeError('Failed to fetch'));
    vi.spyOn(accounts.client(BIA), 'listVaults').mockRejectedValue(new TypeError('Failed to fetch'));
    await books.refreshAll();
    await new Promise((r) => setTimeout(r, 100));
    expect(books.revoked).toEqual({});
    expect(all()).toEqual(was);
  });
});

describe('offline captures are unsent text', () => {
  const capture = (scope: string, vault: string, line: string) => addPending(scope, vault, newPending(line, { title: line }));
  const ana = () => accounts.get(ANA)!;

  it('in the sign-out export and the "to send" mark; wiped after, and only that account', async () => {
    capture(SA, 'v-ana', '!bug de Ana');
    capture(SB, 'v-ana', '!bug de Bia');
    flushSync();
    expect(offline.hasUnsent(ana())).toBe(true);
    expect((await offline.unsentOf(ana())).items.map((i) => i.text)).toEqual(['!bug de Ana']);
    await forgetBooks([books.bookForVault('v-ana')!]); // the book alone never takes them
    expect(loadPending(SA, 'v-ana')).toHaveLength(1);
    await offline.wipeAccount(ana(), 'signed_out');
    expect(loadPending(SA, 'v-ana')).toEqual([]);
    expect(offline.hasUnsent(ana())).toBe(false);
    expect(loadPending(SB, 'v-ana')).toHaveLength(1);
  });

  it('session.ended offers them in the banner', async () => {
    capture(SA, 'v-ana', '!bug x');
    await offline.wipeAccount(ana(), 'session_ended');
    expect(offline.offers.flatMap((r) => r.items.map((i) => i.text))).toEqual(['!bug x']);
    offline.dropRescues(SA);
  });

  it('those without an author: no sign-out, end of session or book that goes exports or deletes them', async () => {
    localStorage.setItem('lumi.p2.pending:v-ana', JSON.stringify([newPending('!bug antigo', {})]));
    localStorage.setItem('lumi.p2.pending:v-x', JSON.stringify([newPending('!bug de outro livro', {})]));
    const was = { ana: localStorage.getItem('lumi.p2.pending:v-ana'), x: localStorage.getItem('lumi.p2.pending:v-x') };
    const same = () => expect({ ana: localStorage.getItem('lumi.p2.pending:v-ana'), x: localStorage.getItem('lumi.p2.pending:v-x') }).toEqual(was);
    expect((await offline.unsentOf(ana())).items).toEqual([]);
    expect(offline.hasUnsent(ana())).toBe(false);
    books.complete = true;
    await pruneUnlisted();
    books.complete = false;
    same();
    await forgetBooks([books.bookForVault('v-ana')!]);
    same();
    expect(await offline.wipeVault(ana(), 'v-ana', 'deleted')).toEqual([]);
    expect(await offline.wipeAccount(ana(), 'session_ended')).toEqual([]);
    expect(offline.offers).toEqual([]);
    expect(await offline.wipeAccount(ana(), 'signed_out')).toEqual([]);
    await forgetAccount(ANA, books.list);
    same();
  });

  it('the boot starts their 14 days and ends them, the list of books read or not', async () => {
    const day = 24 * 3600 * 1000;
    const t0 = Date.UTC(2026, 11, 22);
    localStorage.setItem('lumi.p2.pending:v-x', JSON.stringify([{ ...newPending('!bug antigo', {}), at: 1 }]));
    const clock = vi.spyOn(Date, 'now').mockReturnValue(t0);
    books.complete = false;
    await sweepBoot();
    clock.mockReturnValue(t0 + 14 * day - 1);
    await sweepBoot();
    expect(localStorage.getItem('lumi.p2.pending:v-x')).toContain('!bug antigo');
    clock.mockReturnValue(t0 + 14 * day);
    await sweepBoot();
    expect(localStorage.getItem('lumi.p2.pending:v-x')).toBeNull();
  });

  it('unsent notes of an account this tab does not know: 14 days from the first start that met them, not from the edit', async () => {
    const day = 24 * 3600 * 1000;
    const t0 = Date.UTC(2026, 11, 22);
    await replica('https://c.example', 'u-zoe', 'v-zoe', 'dirty', true);
    await replica('https://c.example', 'u-zoe', 'v-zoe', 'clean', false);
    const zoe = async () => (await offlineStore.listReplicas(scopeKey('https://c.example', 'u-zoe'))).map((r) => r.noteID);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(t0 + 100 * day); // the edit is old
    await offline.sweep();
    expect(await zoe()).toEqual(['dirty']);
    clock.mockReturnValue(t0 + 114 * day - 1);
    await offline.sweep();
    expect(await zoe()).toEqual(['dirty']);
    clock.mockReturnValue(t0 + 114 * day);
    await offline.sweep();
    expect(await zoe()).toEqual([]);
  });

  it('seen markers of a gone book go, its drafts do not', async () => {
    markSeen(SA, 'v-ana', 'n', T);
    saveDraft(SA, 'v-ana', 'n', { text: 'x', re: null });
    await forgetBooks([books.bookForVault('v-ana')!]);
    expect(seenOf(SA, 'v-ana', 'n')).toBeNull();
    expect(draftOf(SA, 'v-ana', 'n').text).toBe('x');
  });
});
