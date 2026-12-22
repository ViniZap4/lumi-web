// @vitest-environment jsdom
//
// SPEC-NAVEGACAO §1.1: every note opened is an entry of its pane, however
// fast the next key comes and whenever the history's lazy chunk arrives.
// `H` / `L` land on the note that was really there before.

import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

// Holds the history's chunk back until the first test lets it in.
const chunk = vi.hoisted(() => {
  let go = (): void => {};
  const wait = new Promise<void>((r) => (go = r));
  return { wait, open: () => go() };
});
vi.mock('./vault/nav.svelte.ts', async (orig) => {
  await chunk.wait;
  return await orig();
});
vi.mock('../lib/dates/settings-api.ts', async (orig) => ({ ...(await orig<typeof import('../lib/dates/settings-api.ts')>()), getBookSettings: vi.fn(async () => ({})) }));
vi.mock('../lib/api.ts', async (orig) => ({ ...(await orig<typeof import('../lib/api.ts')>()), listNotes: vi.fn(), getNoteContent: vi.fn() }));

import VaultHomeView from './VaultHomeView.svelte';
import * as api from '../lib/api.ts';
import { accounts } from '../lib/accounts.svelte.ts';
import { books } from '../lib/books.svelte.ts';
import { notes } from '../lib/notes.svelte.ts';
import { bookShell } from '../lib/settings/shell.ts';
import { vaults } from '../lib/vaults.svelte.ts';

const T = '2026-01-01T00:00:00Z';
const LIST = ['zero', 'one', 'two', 'three'].map((id) => ({ id, vault_id: 'v1', path: id + '.md', title: id, created_at: T, updated_at: T }));
const ws = () => bookShell.ws!;
/** Opens a note as Enter in the explorer does. */
const open = (id: string) => ws().openIn(id, 'current', undefined, { closeFx: true });
const shown = () => notes.selectedID;
/** What the pane's own history says: the notes, `>` on the current one. */
const trail = () => { const l = ws().nav!.entriesOf(); return l.entries.map((e, i) => (i === l.index ? '>' : '') + e.data!.note); };
let cmp: Record<string, any>;

/** The key as the browser sends it: no wait before or after. */
function key(k: string): void {
  const at = document.activeElement && document.activeElement !== document.body ? document.activeElement : window;
  at.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
}
/** The pane shows `note` (and its history reads `list`), and stays there
 *  once every delayed step is done: transitions, content, timers. */
async function lands(note: string, list?: string[]): Promise<void> {
  const ok = (): void => {
    flushSync();
    expect(shown()).toBe(note);
    expect(document.querySelector('.crumb-note')?.textContent).toBe(note);
    if (list) expect(trail()).toEqual(list);
  };
  await vi.waitFor(ok, { timeout: 10_000 });
  await new Promise((r) => setTimeout(r, 200));
  ok();
}

// Compiled up front: the waits below cover the app, not the compiler.
beforeAll(async () => void (await import('../components/FloatingExplorer.svelte')), 120_000);
beforeEach(async () => {
  sessionStorage.clear();
  localStorage.clear();
  vi.mocked(api.listNotes).mockResolvedValue({ notes: LIST, limit: 1000, offset: 0 } as never);
  vi.mocked(api.getNoteContent).mockImplementation(async (_v, id) => ({ id, vault_id: 'v1', path: id + '.md', frontmatter: {}, body: '# ' + id }) as never);
  await accounts.add({ server_url: 'https://a.example', username: 'ana', user_id: 'u1', display_name: 'Ana', added_at: T, expires_at: null, remember: false }, 'tk');
  books.addCreated({ id: 'v1', name: 'Vault', slug: 'vault', created_by: 'u1', created_at: '', owner_user_id: 'u1' }, 'https://a.example#ana');
  books.setActive('v1');
  cmp = mount(VaultHomeView, { target: document.body });
  await vi.waitFor(() => expect(notes.list).toHaveLength(4), { timeout: 10_000 });
  await vi.waitFor(() => expect(document.querySelector('[data-testid="floating-explorer"]')).toBeTruthy(), { timeout: 10_000 }); // the empty book's
  await tick();
});
afterEach(async () => {
  void unmount(cmp);
  document.body.innerHTML = '';
  delete (document as { startViewTransition?: unknown }).startViewTransition;
  await notes.openVault(null);
  books.clear();
  for (const a of [...accounts.list]) await accounts.forget(a.key);
  vaults.clear();
});
const ready = () => vi.waitFor(() => expect(bookShell.ws?.nav).toBeTruthy(), { timeout: 10_000 });

it('notes opened before the history has loaded are in it', async () => {
  open('zero');
  await lands('zero');
  open('one');
  await lands('one');
  open('two');
  await lands('two');
  key('H'); // the shell's own list, until the chunk is here
  await lands('one');
  expect(ws().nav).toBeNull();
  chunk.open();
  await ready();
  await lands('one', ['zero', '>one', 'two']);
  key('L');
  await lands('two');
  key('H');
  await lands('one');
  key('H');
  await lands('zero');
});

it('a note shown only for a moment is an entry too', async () => {
  await ready();
  for (const id of ['zero', 'one', 'two']) open(id);
  await tick(); // one paint: the explorer is off the page
  key('H');
  await lands('one', ['zero', '>one', 'two']);
});

it('a note opened right after H is recorded, and H from it goes to the one before', async () => {
  await ready();
  for (const id of ['zero', 'one', 'two']) {
    open(id);
    await lands(id);
  }
  key('H');
  open('three');
  await lands('three');
  expect(shown()).toBe('three');
  expect(trail()).toEqual(['zero', 'one', '>three']);
  key('H');
  await lands('one');
});

it('H while the next note is still sliding in goes back to the one just left', async () => {
  await ready();
  open('zero');
  await lands('zero');
  open('one');
  await lands('one');
  // A browser with View Transitions changes the page a moment later.
  (document as unknown as { startViewTransition: unknown }).startViewTransition = (cb: () => unknown) => {
    const done = new Promise((r) => setTimeout(r, 25)).then(cb);
    return { finished: done, ready: done, updateCallbackDone: done };
  };
  open('two');
  expect(shown()).toBe('one');
  key('H');
  await lands('one', ['zero', '>one', 'two']);
  // Two notes in one go, then back: the first of them.
  open('two');
  open('three');
  key('H');
  await lands('two', ['zero', 'one', '>two', 'three']);
});

it('reopening the note already there adds nothing', async () => {
  await ready();
  for (const id of ['zero', 'one', 'one']) {
    open(id);
    await lands(id);
  }
  expect(trail()).toEqual(['zero', '>one']);
});
