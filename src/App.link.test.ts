// @vitest-environment jsdom
//
// The address of a note opens that note (SPEC-PARTE2 §8): at launch and on a
// reload, where the book shell mounts before boot() returns and would write
// its own address over the link; and in a tab already open, where the browser
// says `popstate` before `hashchange`.

import 'fake-indexeddb/auto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';
import App from './App.svelte';
import { accounts } from './lib/accounts.svelte.ts';
import { books } from './lib/books.svelte.ts';
import { notes } from './lib/notes.svelte.ts';
import { uiState } from './lib/uistate.svelte.ts';
import { rememberLastNote } from './lib/book-home.ts';

const AT = '2026-01-01T00:00:00Z';
const note = (id: string) => ({ id, vault_id: 'v1', path: `${id}.md`, title: id.toUpperCase(), created_at: AT, updated_at: AT });
const NOTES = ['a', 'b', 'c'].map(note);
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
async function server(url: string): Promise<Response> {
  const p = new URL(String(url), 'https://ana.example').pathname;
  if (p === '/api/vaults') return json({ vaults: [{ id: 'v1', slug: 'livro', name: 'Livro', role: 'Admin', created_at: AT, updated_at: AT }] });
  if (p === '/api/vaults/v1/notes') return json({ notes: NOTES, limit: 200, offset: 0 });
  const m = /^\/api\/vaults\/v1\/notes\/(\w)$/.exec(p);
  if (m) return json({ ...note(m[1]), content: `texto ${m[1]}`, frontmatter: {} });
  return json({ error: 'not_found' }, 404);
}

const proto = Element.prototype as unknown as Record<string, unknown>;
proto.getAnimations ??= () => [];
proto.animate ??= () => ({ finished: Promise.resolve(), cancel() {}, finish() {}, play() {}, pause() {}, playState: 'finished' });

let app: Record<string, any>;
const opened = vi.spyOn(notes, 'select');
const shows = (id: string) => vi.waitFor(() => {
  expect(notes.selectedID).toBe(id);
  expect(location.hash).toBe(`#/b/v1/n/${id}`);
  expect(uiState.pendingNote).toBeNull();
}, { timeout: 15_000 });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What a browser does when a link is typed or pasted over the address. */
function paste(hash: string): void {
  history.pushState(null, '', hash);
  window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

beforeAll(async () => {
  vi.stubGlobal('fetch', server);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  await accounts.add({ server_url: 'https://ana.example', username: 'ana', user_id: 'u1', display_name: 'Ana', added_at: AT, expires_at: null, remember: false }, 'tk');
  await books.refreshAll();
  books.setActive(books.list[0].id);
  // What the book would open by itself: not the note of the link.
  rememberLastNote('v1', 'a');
  history.replaceState(null, '', '/#/b/v1/n/b');
  app = mount(App, { target: document.body });
});
afterAll(async () => {
  await unmount(app);
  // Chunks the shell asks for while it closes: all in before the test ends.
  await Promise.all([import('./lib/unowned.ts'), import('./lib/attachments/store.ts')]);
  await wait(0);
  vi.unstubAllGlobals();
});

it('reload on a note link opens the note, and only that one', async () => {
  await shows('b');
  await wait(50);
  expect(opened.mock.calls.map((c) => c[0])).toEqual(['b']);
});

it('pasting a link in an open tab opens it, also a second time', async () => {
  // The book's history listens for popstate (its own chunk).
  await vi.waitFor(() => expect(history.state?.lumiNav).toBe(1), { timeout: 15_000 });
  paste('#/b/v1/n/c');
  await shows('c');
  paste('#/b/v1/n/b');
  await shows('b');
  paste('#/b/v1/n/c');
  await shows('c');
});

it('the browser back moves the pane, and the address is the note shown', async () => {
  opened.mockClear();
  // The three guard entries as a launch leaves them, then a move inside the app.
  history.replaceState({ lumiNav: 0 }, '', '#/b/v1/n/a');
  history.pushState({ lumiNav: 1 }, '', '#/b/v1/n/c');
  history.back();
  await vi.waitFor(() => expect(history.state?.lumiNav).toBe(1), { timeout: 5000 });
  await shows('b');
  await wait(100);
  expect(history.state?.lumiNav).toBe(1);
  expect(location.hash).toBe('#/b/v1/n/b'); // what a reload would open
  expect(opened.mock.calls.map((c) => c[0])).toEqual(['b']);
});

it('a link to an unknown book still gives the notice and opens nothing', async () => {
  await wait(450); // past the guard of the step before
  opened.mockClear();
  paste('#/b/fora/n/a');
  expect(uiState.notice).toMatch(/livro que não está neste aparelho/);
  expect(uiState.pendingNote).toBeNull();
  expect(opened).not.toHaveBeenCalled();
});
