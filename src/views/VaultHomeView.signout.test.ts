// @vitest-environment jsdom
//
// SPEC-NAVEGACAO §1.3 (LGPD): signing out of one account of several, a
// revoked book or one taken off the list leaves no note title or id of it
// in any history, on screen or in sessionStorage, whatever is opened next.

import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

vi.mock('../lib/dates/settings-api.ts', async (orig) => ({ ...(await orig<typeof import('../lib/dates/settings-api.ts')>()), getBookSettings: vi.fn(async () => ({})) }));
vi.mock('../lib/api.ts', async (orig) => ({ ...(await orig<typeof import('../lib/api.ts')>()), listNotes: vi.fn(), getNoteContent: vi.fn() }));

import VaultHomeView from './VaultHomeView.svelte';
import * as api from '../lib/api.ts';
import { accounts } from '../lib/accounts.svelte.ts';
import { books } from '../lib/books.svelte.ts';
import { foreignNotes } from '../lib/foreign-notes.svelte.ts';
import { appNav, APP_NAV_KEY } from '../lib/nav/app-nav.svelte.ts';
import { NAV_KEY } from '../lib/nav/listed.ts';
import { notes } from '../lib/notes.svelte.ts';
import { bookShell } from '../lib/settings/shell.ts';
import { vaults } from '../lib/vaults.svelte.ts';

const T = '2026-01-01T00:00:00Z';
const A = 'https://a.example#ana';
const LISTS: Record<string, string[]> = { va: ['a-one', 'a-two'], vb: ['b-one', 'b-two'] };
const ws = () => bookShell.ws!;
const book = (vault: string) => books.bookForVault(vault)!.id;
const trail = (id?: string) => { const l = ws().nav!.entriesOf(id); return l.entries.map((e, i) => (i === l.index ? '>' : '') + e.data!.note); };
/** Everything the tab keeps for the histories. */
const stored = () => Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i)!).filter((k) => k.startsWith(NAV_KEY) || k === APP_NAV_KEY).map((k) => k + sessionStorage.getItem(k)).join('\n');
/** The title is in capitals, the id is not: neither may stay. */
const ofA = /a-(one|two)|\bva\b|Livro da Ana/i;
let cmp: Record<string, any>;

const until = (fn: () => void) => vi.waitFor(() => (flushSync(), fn()), { timeout: 10_000 });
/** Every delayed step done: timers, transitions, the lazy clean-up. */
const quiet = async () => { await new Promise((r) => setTimeout(r, 250)); flushSync(); };
async function show(vault: string, note: string): Promise<void> {
  if (vaults.selectedID !== vault) books.setActive(book(vault));
  await until(() => expect(notes.list.map((n) => n.id)).toEqual(LISTS[vault]));
  ws().openIn(note, 'current', undefined, { closeFx: true });
  await until(() => expect(notes.selectedID).toBe(note));
  await quiet();
}

beforeAll(async () => {
  await Promise.all([import('../components/FloatingExplorer.svelte'), import('../components/NotePane.svelte'), import('./vault/nav.svelte.ts')]);
}, 120_000);
beforeEach(async () => {
  sessionStorage.clear();
  localStorage.clear();
  vi.mocked(api.listNotes).mockImplementation(async (v) => ({ notes: LISTS[v]!.map((id) => ({ id, vault_id: v, path: id + '.md', title: id.toUpperCase(), created_at: T, updated_at: T })), limit: 1000, offset: 0 }) as never);
  vi.mocked(api.getNoteContent).mockImplementation(async (v, id) => ({ id, vault_id: v, path: id + '.md', frontmatter: {}, body: '# ' + id }) as never);
  for (const [server_url, username, id, name] of [['https://a.example', 'ana', 'va', 'Livro da Ana'], ['https://b.example', 'bia', 'vb', 'Livro da Bia']] as const) {
    await accounts.add({ server_url, username, user_id: username, display_name: username, added_at: T, expires_at: null, remember: false }, 'tk');
    books.addCreated({ id, name, slug: id, created_by: username, created_at: '', owner_user_id: username }, `${server_url}#${username}`);
  }
  books.homeOpen = false;
  books.setActive(book('va'));
  appNav().install();
  cmp = mount(VaultHomeView, { target: document.body });
  await until(() => expect(bookShell.ws?.nav).toBeTruthy());
});
afterEach(async () => {
  void unmount(cmp);
  document.body.innerHTML = '';
  appNav().destroy();
  appNav().drop();
  await notes.openVault(null);
  books.clear();
  for (const a of [...accounts.list]) await accounts.forget(a.key);
  vaults.clear();
  foreignNotes.clear();
});

/** Everything this browser keeps, the list of books itself apart. */
const kept = () => [localStorage, sessionStorage]
  .flatMap((s) => Array.from({ length: s.length }, (_, i) => s.key(i)! + s.getItem(s.key(i)!)))
  .filter((x) => !x.startsWith('lumi.tab.') && !x.startsWith('lumi.activeBook')).join('\n');

it('signing out of one account drops its notes from the pane and from the storage, for good', async () => {
  await show('vb', 'b-one');
  await show('va', 'a-one');
  await show('va', 'a-two');
  expect(trail()).toEqual(['b-one', 'a-one', '>a-two']);
  expect(stored()).toMatch(ofA);

  books.removeAccount(A);
  await accounts.forget(A);
  await quiet();
  expect(JSON.stringify(ws().nav!.entriesOf())).not.toMatch(ofA);
  expect(stored()).not.toMatch(ofA);
  // Nor under any other key: recents, last note, counts, layouts.
  expect(kept()).not.toMatch(ofA);

  await show('vb', 'b-two');
  expect(trail()).toEqual(['b-one', '>b-two']);
  expect(JSON.stringify(ws().nav!.entriesOf())).not.toMatch(ofA);
  expect(stored()).toContain('b-two');
  expect(stored()).not.toMatch(ofA);
  expect(ws().nav!.back()).toBe(true);
  await until(() => expect(notes.selectedID).toBe('b-one'));
});

it('signing out while a note of the account is still on its way in leaves nothing either', async () => {
  await show('vb', 'b-one');
  await show('va', 'a-one');
  ws().openIn('a-two', 'current', undefined, { closeFx: true });
  books.removeAccount(A);
  await quiet();
  await show('vb', 'b-two');
  expect(trail()).toEqual(['b-one', '>b-two']);
  expect(stored()).not.toMatch(ofA);
});

it('every pane of a split loses them, the open book being another', async () => {
  await show('va', 'a-one');
  await show('vb', 'b-one');
  ws().openIn('b-two', 'vsplit', undefined, { closeFx: true });
  await until(() => expect(ws().panes.leafList).toHaveLength(2));
  await quiet();
  const ids = ws().panes.leafList.map((l) => l.id);
  expect(ids.some((id) => trail(id).includes('a-one'))).toBe(true);
  books.removeAccount(A);
  await quiet();
  for (const id of ids) expect(trail(id).join()).not.toMatch(ofA);
  expect(stored()).not.toMatch(ofA);
});

it.each<[string, () => void]>([
  ['a revoked book', () => books.markRevoked('va', A, 'removed')],
  ['a book taken off the list', () => books.removeFromList(book('va'))],
])('%s leaves too', async (_, go) => {
  await show('va', 'a-one');
  await show('vb', 'b-one');
  expect(stored()).toMatch(ofA);
  go();
  await quiet();
  expect(trail()).toEqual(['>b-one']);
  expect(stored()).not.toMatch(ofA);
});

it('a first note still on its way in when its account signs out is never an entry', async () => {
  await until(() => expect(notes.list).toHaveLength(2));
  ws().openIn('a-one', 'current', undefined, { closeFx: true });
  books.removeAccount(A);
  await quiet();
  await show('vb', 'b-one');
  expect(trail()).toEqual(['>b-one']);
  expect(stored()).not.toMatch(ofA);
});

it('a revoked book is not recorded, its note still on screen; readable again, it is', async () => {
  await show('vb', 'b-one');
  await show('va', 'a-one');
  await until(() => expect(localStorage.getItem('lumi.lastNote.v1:va')).toBe('a-one'));
  books.markRevoked('va', A, 'removed');
  await quiet();
  expect(kept()).not.toMatch(/a-(one|two)/i);
  // Its note is open, and so is the way to another one: nothing is kept.
  expect(notes.selectedID).toBe('a-one');
  ws().nav!.settle();
  expect(kept()).not.toMatch(/a-(one|two)/i);
  ws().openIn('a-two', 'current', undefined, { closeFx: true });
  await until(() => expect(notes.selectedID).toBe('a-two'));
  ws().openIn('a-one', 'vsplit', undefined, { closeFx: true });
  await until(() => expect(ws().panes.leafList).toHaveLength(2));
  await quiet();
  ws().nav!.settle();
  expect(JSON.stringify(ws().nav!.entriesOf())).not.toMatch(/a-(one|two)/i);
  expect(kept()).not.toMatch(/a-(one|two)/i);

  books.clearRevoked('va');
  await quiet();
  await show('vb', 'b-one');
  await show('va', 'a-one');
  expect(trail().slice(-2)).toEqual(['b-one', '>a-one']);
  expect(localStorage.getItem('lumi.lastNote.v1:va')).toBe('a-one');
});

it('readable again and another book opened in the same instant: the top bar and the panes hold', async () => {
  await show('va', 'a-one');
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const thrown: unknown[] = [];
  const on = (e: Event) => thrown.push((e as ErrorEvent).error ?? e);
  window.addEventListener('error', on);
  books.markRevoked('va', A, 'removed');
  await quiet();
  ws().openIn('a-two', 'current', undefined, { closeFx: true });
  await until(() => expect(notes.selectedID).toBe('a-two'));
  ws().openIn('a-one', 'vsplit', undefined, { closeFx: true });
  await until(() => expect(ws().panes.leafList).toHaveLength(2));
  await quiet();
  books.clearRevoked('va');
  await show('vb', 'b-one');
  window.removeEventListener('error', on);
  expect(thrown).toEqual([]);
  expect(errors).not.toHaveBeenCalled();
  expect(document.querySelector('.crumb-note')?.textContent).toBe('B-ONE');
});

it('the session of the open book ended by the server: nothing more of it is kept', async () => {
  await show('vb', 'b-one');
  await show('va', 'a-one');
  books.endAccount(A);
  await quiet();
  ws().openIn('a-two', 'current', undefined, { closeFx: true });
  await until(() => expect(notes.selectedID).toBe('a-two'));
  await quiet();
  ws().nav!.settle();
  expect(kept()).not.toMatch(/a-(one|two)/i);
  expect(localStorage.getItem('lumi.lastNote.v1:vb')).toBe('b-one');
});

it('a book that comes back through a second account keeps nothing of the first', async () => {
  await show('vb', 'b-one');
  await show('va', 'a-one');
  books.switchServer(book('va'), { server_url: 'https://b.example', account: 'bia', federation_role: null });
  await show('vb', 'b-two');
  expect(JSON.stringify(ws().nav!.entriesOf())).not.toMatch(/a-(one|two)/i);
  expect(kept()).not.toMatch(/a-(one|two)/i);
});

it('a note asked for just before its book leaves is not opened in the next book', async () => {
  await show('vb', 'b-one');
  await show('va', 'a-one');
  const select = vi.spyOn(notes, 'select');
  // The transition calls back only after the sign-out.
  let swap: (() => unknown) | null = null;
  const doc = document as unknown as Record<string, unknown>;
  doc.startViewTransition = (cb: () => unknown) => {
    const done = new Promise<void>((r) => (swap = async () => { await cb(); r(); }));
    return { ready: done, finished: done, updateCallbackDone: done, skipTransition() {} };
  };
  try {
    ws().openIn('a-two', 'current', undefined, { closeFx: true });
    expect(swap).not.toBeNull();
    books.removeAccount(A);
    await swap!();
    expect(select.mock.calls.map((c) => c[0])).not.toContain('a-two');
  } finally {
    delete doc.startViewTransition;
    select.mockRestore();
  }
});

it('a revoked book opened from the list, then taken off it, leaves no name', async () => {
  await show('vb', 'b-one');
  books.markRevoked('va', A, 'removed');
  books.setActive(book('va'));
  await quiet();
  books.removeFromList(book('va'));
  await quiet();
  expect(stored()).toContain('Livro da Bia');
  expect(stored()).not.toMatch(ofA);
});

it('nothing leaves while the books stay', async () => {
  await show('va', 'a-one');
  await show('vb', 'b-one');
  books.moveBook(book('vb'), 'up');
  await quiet();
  expect(trail()).toEqual(['a-one', '>b-one']);
});
