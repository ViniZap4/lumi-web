// @vitest-environment jsdom
//
// The book shell with the floating explorer as the ONLY navigation
// (SPEC-PARTE2 §2, owner decision 2026-11-24): a book opens on its last
// note (per book, per device) or on a calm empty home with the explorer
// floating on top; `-`, the top-bar button, the palette and `:explore`
// open it; `gb` and the book chip drop the book switcher under the chip
// (`h` at the explorer's book root too); `[`/`]` still cycle books;
// file operations run inside it; splits, deep links and a 10k-note book
// keep working.

import { rememberedCursor, forgetCursor } from '../lib/home/home-cursor.ts';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';

// Book settings (folder rules) never reach the network in tests.
vi.mock('../lib/dates/settings-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/dates/settings-api.ts')>()),
  getBookSettings: vi.fn(async () => ({})),
}));
vi.mock('../lib/api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api.ts')>();
  return {
    ...actual,
    listNotes: vi.fn(),
    getNoteContent: vi.fn(),
    createNote: vi.fn(),
    updateNote: vi.fn(),
    deleteNote: vi.fn(),
    ops: vi.fn(async () => ({ results: [], partial: false })),
  };
});

import VaultHomeView from './VaultHomeView.svelte';
import * as api from '../lib/api.ts';
import { vaults } from '../lib/vaults.svelte.ts';
import { notes, PAGE_SIZE } from '../lib/notes.svelte.ts';
import { accounts } from '../lib/accounts.svelte.ts';
import { books } from '../lib/books.svelte.ts';
import { uiState } from '../lib/uistate.svelte.ts';
import { toasts } from '../lib/toasts.svelte.ts';
import { offline } from '../lib/offline.svelte.ts';
import { LAST_NOTE_KEY, rememberScroll } from '../lib/book-home.ts';
import { editorSettings } from '../lib/editor-settings.svelte.ts';
import { readRecents, RECENTS_KEY } from '../lib/home/recents.ts';
import type { NoteSummary } from '../lib/types.ts';

// jsdom has no Web Animations: svelte's transitions need a stand-in.
const proto = Element.prototype as unknown as Record<string, unknown>;
proto.getAnimations ??= () => [];
// Toasts slide in through svelte transitions (element.animate).
proto.animate ??= function () {
  return { finished: Promise.resolve(), cancel() {}, finish() {}, play() {}, pause() {}, onfinish: null, oncancel: null, playState: 'finished' };
};

const note = (id: string, path: string, title = id, updated = '2026-01-01T00:00:00Z'): NoteSummary => ({
  id, vault_id: 'v1', path, title, created_at: '2026-01-01T00:00:00Z', updated_at: updated,
});

const VAULT = [
  note('two', 'two.md', 'Two', '2026-01-02T00:00:00Z'),
  note('inner', 'alpha/inner.md', 'Inner', '2026-01-05T00:00:00Z'),
  note('deep', 'alpha/nested/deep.md', 'Deep', '2026-01-04T00:00:00Z'),
  note('b1', 'beta/b1.md', 'B1', '2026-01-03T00:00:00Z'),
  note('one', 'one.md', 'One', '2026-01-01T00:00:00Z'),
];

let target: HTMLElement;
let cmp: Record<string, any> | null = null;

function serve(all: NoteSummary[]) {
  vi.mocked(api.listNotes).mockImplementation(async (_v, o = {}) => {
    const off = o.offset ?? 0;
    const lim = Math.min(o.limit ?? 50, PAGE_SIZE);
    return { notes: all.slice(off, off + lim), limit: lim, offset: off };
  });
}

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}

// Time-bounded, not iteration-bounded: on a slow CI runner the lazy
// chunks and async reads (e.g. the book settings for folder rules) can
// take more than 100 settle() rounds.
async function waitFor<T>(fn: () => T | null | undefined | false, label: string, ms = 5000): Promise<T> {
  const deadline = Date.now() + ms;
  for (let i = 0; i < 100 || Date.now() < deadline; i++) {
    const v = fn();
    if (v) return v;
    await settle();
  }
  throw new Error(`timed out waiting for ${label}`);
}

function send(key: string, init: KeyboardEventInit = {}): void {
  const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  (document.activeElement && document.activeElement !== document.body ? document.activeElement : window).dispatchEvent(ev);
}

/** Separate key presses, the view settled after each. */
async function press(...keys: string[]): Promise<void> {
  for (const key of keys) {
    send(key);
    await settle();
  }
}

/** One chord (`g h`): its keys back to back. A chord expires, so settling
 *  in between would lose it on a slow machine. */
async function chord(...keys: string[]): Promise<void> {
  for (const key of keys) send(key);
  await settle();
}

async function ctrl(key: string): Promise<void> {
  send(key, { ctrlKey: true });
  await settle();
}

/** `Ctrl-w` then `key`, one chord. */
async function win(key: string): Promise<void> {
  send('w', { ctrlKey: true });
  send(key);
  await settle();
}

const fx = () => target.querySelector<HTMLElement>('[data-testid="floating-explorer"]');
/** Início's cursor memory (gb opens Início on the open book, LUMI-144). */
const homeKey = () => rememberedCursor().key;
const fxRows = () => Array.from(target.querySelectorAll('[data-testid="col-fx-cur"] [role="option"] .name')).map((e) => e.textContent);
const fxCursor = () => target.querySelector('[data-testid="col-fx-cur"] [aria-selected="true"] .name')?.textContent ?? null;
const home = () => target.querySelector<HTMLElement>('[data-testid="book-home"]');
const openTitle = () => target.querySelector('.crumb-note')?.textContent ?? null;
const legend = () => target.querySelector('[data-testid="command-legend"]')?.textContent ?? '';

async function mountView(): Promise<void> {
  cmp = mount(VaultHomeView, { target });
  await waitFor(() => notes.vaultID === 'v1' && !notes.loadingList && notes.list.length > 0, 'notes');
  await settle();
}

/** Open note `name` through the floating explorer (rows by title). */
async function openThroughExplorer(...path: string[]): Promise<void> {
  if (!fx()) await press('-');
  await waitFor(fx, 'explorer');
  await chord('g', 'h');
  for (const name of path) {
    const i = fxRows().indexOf(name);
    expect(i, `row ${name} in ${fxRows().join(',')}`).toBeGreaterThanOrEqual(0);
    await chord('g', 'g');
    for (let k = 0; k < i; k++) await press('j');
    await press('l');
  }
  await waitFor(() => !fx() && notes.content, 'note open');
}

// The lazy chunks these tests wait for, compiled before any of them starts:
// the waits below then cover the app alone, not the machine's compile time.
beforeAll(async () => {
  await Promise.all([
    import('../components/FloatingExplorer.svelte'),
    import('../components/CommandPalette.svelte'),
    import('../components/HelpOverlay.svelte'),
    import('../components/AccountChip.svelte'),
    import('../components/NotePane.svelte'),
    import('./vault/nav.svelte.ts'),
  ]);
}, 120_000);

beforeEach(async () => {
  try { localStorage.clear(); } catch { /* none */ }
  serve(VAULT);
  vi.mocked(api.getNoteContent).mockImplementation(async (_v, id) => ({
    id, vault_id: 'v1', path: VAULT.find((n) => n.id === id)?.path ?? `${id}.md`, frontmatter: {}, body: `# body of ${id}\n\nsee [one](/one.md)`,
  }));
  await accounts.add(
    { server_url: 'https://lumi.work.com', username: 'ana', user_id: 'u1', display_name: 'Ana', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: false },
    'tk',
  );
  books.addCreated({ id: 'v1', name: 'Vault', slug: 'vault', created_by: 'u1', created_at: '', owner_user_id: 'u1' }, 'https://lumi.work.com#ana');
  books.setActive('v1');
  target = document.createElement('div');
  document.body.appendChild(target);
});

afterEach(async () => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
  await notes.openVault(null);
  books.clear();
  for (const a of [...accounts.list]) await accounts.forget(a.key);
  vaults.clear();
  toasts.clear();
  uiState.pendingNote = null;
  uiState.pendingDates = null;
  uiState.launchRestore = false;
  books.homeOpen = false;
  uiState.helpOpen = false;
  editorSettings.update({ onBookOpen: 'root' });
});

describe('opening a book', () => {
  it('no last note: a quiet backdrop (name, sync · count, ways out; no list) with the explorer floating on top', async () => {
    await mountView();
    expect(home()).not.toBeNull();
    // The book's name large (Mac 2026-12-03: never a blank-looking window).
    expect(home()!.querySelector('h1.q-name')!.textContent).toBe('Vault');
    // HOME2: the book's recents live in Início now; the backdrop has no list.
    expect(home()!.querySelector('.recent, [data-recent]')).toBeNull();
    expect(home()!.querySelector('.sync-dot-wrap')).not.toBeNull();
    expect(home()!.textContent).toContain('5 notas');
    // The sync state in pt-BR and the ways out, each a button.
    expect(home()!.querySelector('[data-testid="home-state"]')!.textContent).toMatch(/^[a-zà-ú ·]+$/);
    const ways = Array.from(home()!.querySelectorAll('.q-keys button')).map((b) => b.textContent!.replace(/\s+/g, ' ').trim());
    expect(ways).toEqual(['- explorador', 'Esc início', 'gb livros', '␣ comandos', '? atalhos']);
    // No explorer column, no books sidebar: only the floating overlay.
    expect(target.querySelector('[data-testid="miller"]')).toBeNull();
    expect(target.querySelector('.col-parent, .col-current')).toBeNull();
    await waitFor(fx, 'auto-opened explorer');
    expect(fx()!.getAttribute('data-level')).toBe('files');
    expect(fxRows()).toEqual(['alpha', 'beta', 'One', 'Two']);
    expect(fx()!.contains(document.activeElement)).toBe(true);
  });

  it('opening a note remembers it; "Última nota, no mesmo estado" reopens on it (per book, per device)', async () => {
    editorSettings.update({ onBookOpen: 'last_note' });
    await mountView();
    await openThroughExplorer('alpha', 'Inner');
    expect(openTitle()).toBe('Inner');
    expect(localStorage.getItem(LAST_NOTE_KEY + 'v1')).toBe('inner');
    unmount(cmp!);
    cmp = null;
    await notes.openVault(null);
    await mountView();
    await waitFor(() => notes.selectedID === 'inner' && openTitle() === 'Inner', 'restored note');
    expect(home()).toBeNull();
    expect(fx()).toBeNull();
  });

  it('"Navegação na raiz do livro" (default): home + explorer at the book root, even with a last note', async () => {
    localStorage.setItem(LAST_NOTE_KEY + 'v1', 'inner');
    await mountView();
    expect(home()).not.toBeNull();
    await waitFor(fx, 'explorer');
    expect(fxRows()).toEqual(['alpha', 'beta', 'One', 'Two']);
    expect(notes.selectedID).toBeNull();
  });

  it('"Navegação na pasta da última nota": explorer in the last note\'s folder, its row selected', async () => {
    editorSettings.update({ onBookOpen: 'last_folder' });
    localStorage.setItem(LAST_NOTE_KEY + 'v1', 'inner');
    await mountView();
    expect(home()).not.toBeNull();
    await waitFor(() => fx() && fxCursor() === 'Inner', 'explorer at alpha/Inner');
    expect(fxRows()).toContain('Inner');
    expect(fxRows()).not.toContain('beta');
  });

  it('"Navegação na pasta da última nota" without a last note: the root', async () => {
    editorSettings.update({ onBookOpen: 'last_folder' });
    await mountView();
    await waitFor(fx, 'explorer');
    expect(fxRows()).toEqual(['alpha', 'beta', 'One', 'Two']);
  });

  it('a launch with "Última nota aberta" restores the book fully whatever the book setting', async () => {
    localStorage.setItem(LAST_NOTE_KEY + 'v1', 'inner');
    uiState.launchRestore = true;
    await mountView();
    await waitFor(() => notes.selectedID === 'inner' && openTitle() === 'Inner', 'restored note');
    expect(uiState.launchRestore).toBe(false);
    expect(fx()).toBeNull();
  });

  it('same state: the reader scroll of the last note is restored', async () => {
    editorSettings.update({ onBookOpen: 'last_note' });
    localStorage.setItem(LAST_NOTE_KEY + 'v1', 'inner');
    rememberScroll('v1', 'inner', 240);
    const raf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => setTimeout(() => cb(0), 0)) as typeof requestAnimationFrame;
    try {
      // jsdom has no layout: give the reader a tall page.
      Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get() { return 2000; } });
      await mountView();
      await waitFor(() => notes.selectedID === 'inner' && openTitle() === 'Inner', 'restored note');
      await waitFor(() => [...target.querySelectorAll<HTMLElement>('*')].some((e) => e.scrollTop === 240), 'scroll restored');
    } finally {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollHeight;
      globalThis.requestAnimationFrame = raf;
    }
  });

  it('opening a note records it in Início → Recentes (per account, tab-only account in sessionStorage)', async () => {
    await mountView();
    await openThroughExplorer('alpha', 'Inner');
    await waitFor(() => readRecents('https://lumi.work.com#ana', sessionStorage).length > 0, 'recent recorded');
    expect(readRecents('https://lumi.work.com#ana', sessionStorage)[0]).toMatchObject({ vault: 'v1', note: 'inner', title: 'Inner', kind: 'markdown' });
    expect(localStorage.getItem(RECENTS_KEY + 'https://lumi.work.com#ana')).toBeNull();
  });

  it('Início asked for the agenda: the book opens with the dates sheet, no explorer', async () => {
    uiState.pendingDates = { vault: 'v1', what: 'agenda' };
    await mountView();
    await waitFor(() => uiState.pendingDates === null, 'consumed');
    expect(fx()).toBeNull();
  });

  it('a last note that no longer exists falls back to the home + explorer', async () => {
    localStorage.setItem(LAST_NOTE_KEY + 'v1', 'gone');
    await mountView();
    expect(home()).not.toBeNull();
    await waitFor(fx, 'explorer');
  });

  it('an empty book: home says so, the explorer still floats', async () => {
    serve([]);
    cmp = mount(VaultHomeView, { target });
    await waitFor(() => notes.vaultID === 'v1' && !notes.loadingList, 'list');
    await settle();
    expect(home()!.textContent).toContain('Livro vazio — a cria uma nota');
    expect(home()!.querySelector('[data-testid="home-count"]')).toBeNull();
    await waitFor(fx, 'explorer');
    expect(fx()!.textContent).toContain('Pasta vazia');
  });

  it('a deep link opens its note directly (no overlay)', async () => {
    uiState.pendingNote = { vault: 'v1', note: 'deep' };
    await mountView();
    await waitFor(() => openTitle() === 'Deep', 'deep link');
    expect(fx()).toBeNull();
    expect(window.location.hash).toBe('#/b/v1/n/deep');
  });
});

describe('the floating explorer is the only navigation', () => {
  it('- in the reader opens it at the note folder; Esc closes it back to the note', async () => {
    await mountView();
    await openThroughExplorer('alpha', 'nested', 'Deep');
    await press('-');
    await waitFor(fx, 'explorer');
    expect(fxRows()).toEqual(['Deep']);
    expect(fxCursor()).toBe('Deep');
    await press('Escape');
    expect(fx()).toBeNull();
    expect(openTitle()).toBe('Deep');
  });

  it('h in the reader and the top-bar Explorer button open it too', async () => {
    await mountView();
    await openThroughExplorer('Two');
    await press('h');
    await waitFor(fx, 'explorer via h');
    await press('q');
    target.querySelector<HTMLButtonElement>('[data-testid="explorer-button"]')!.click();
    await waitFor(fx, 'explorer via button');
    expect(target.querySelector('[data-testid="explorer-button"]')!.getAttribute('aria-expanded')).toBe('true');
  });

  it('the palette: "Open explorer" and :explore', async () => {
    await mountView();
    await openThroughExplorer('One');
    await press(' ');
    const input = await waitFor(() => target.querySelector<HTMLInputElement>('[data-testid="palette"] input'), 'palette');
    input.value = 'abrir o explorador';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await waitFor(fx, 'explorer from palette');
    await press('Escape');
    // `Space ;` (`:` is vim only): a leading `;` turns the palette into
    // the command line.
    await press(' ');
    const pal = await waitFor(() => target.querySelector<HTMLInputElement>('[data-testid="palette"] input'), 'palette');
    pal.value = ';';
    pal.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    expect(target.querySelector('[data-testid="palette"] .prompt')?.textContent).toBe(':');
    expect(pal.value).toBe('');
    const ex = await waitFor(() => target.querySelector<HTMLInputElement>('[data-testid="palette"] input'), 'ex line');
    ex.value = 'explore';
    ex.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    ex.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await waitFor(fx, 'explorer from :explore');
  });

  it('the empty book: j opens the explorer; q closes a note into the explorer on its row; Esc, Esc goes to Início (no dead ends)', async () => {
    await mountView();
    await waitFor(fx, 'explorer');
    await press('Escape');
    expect(fx()).toBeNull();
    // The backdrop has no list: a motion opens the explorer, the list.
    await press('j');
    await waitFor(fx, 'explorer from j');
    await openThroughExplorer('alpha', 'Inner');
    await press('q');
    await waitFor(home, 'backdrop again');
    expect(notes.selectedID).toBeNull();
    expect(localStorage.getItem(LAST_NOTE_KEY + 'v1')).toBeNull();
    // Closing the last note opens the explorer on that note's row.
    await waitFor(() => fx() && fxCursor() === 'Inner', 'explorer on the closed note');
    expect(fx()!.contains(document.activeElement)).toBe(true);
    // Esc on the explorer leaves the bare backdrop: it never bounces back.
    await press('Escape');
    await settle();
    expect(fx()).toBeNull();
    expect(home()).not.toBeNull();
    expect(books.homeOpen).toBe(false);
    await press('Escape');
    expect(books.homeOpen).toBe(true);
  });

  it(':q and Ctrl-w q on the only pane close into the explorer too', async () => {
    await mountView();
    await openThroughExplorer('Two');
    await win('q');
    await waitFor(() => fx() && fxCursor() === 'Two', 'explorer after Ctrl-w q');
    expect(notes.selectedID).toBeNull();
  });

  it('closing the agenda with no note open brings the explorer up', async () => {
    uiState.pendingDates = { vault: 'v1', what: 'agenda' };
    await mountView();
    await waitFor(() => uiState.pendingDates === null, 'consumed');
    await settle();
    expect(fx()).toBeNull();
    expect(home()).toBeNull();
    await press('q');
    await waitFor(fx, 'explorer after the agenda');
    expect(home()).not.toBeNull();
  });

  it('a deep link to a note that is gone: a toast, and the explorer on the book', async () => {
    uiState.pendingNote = { vault: 'v1', note: 'gone' };
    await mountView();
    await waitFor(fx, 'explorer');
    expect(toasts.list.map((t) => t.text).join(' ')).toContain('não está neste livro');
    expect(fxRows()).toEqual(['alpha', 'beta', 'One', 'Two']);
  });

  it('the open note deleted elsewhere closes with a toast; the explorer opens on its folder', async () => {
    await mountView();
    await openThroughExplorer('alpha', 'Inner');
    notes.applyChanges('v1', [], [{ id: 'inner' }]);
    await waitFor(() => fx(), 'explorer after the delete');
    expect(notes.selectedID).toBeNull();
    expect(fxRows()).toEqual(['nested']);
    expect(fxRows()).not.toContain('beta');
    expect(toasts.list.map((t) => t.text).join(' ')).toContain('“Inner” saiu do livro');
  });

  it('…unless it holds unsent edits: it stays open', async () => {
    await mountView();
    await openThroughExplorer('Two');
    const spy = vi.spyOn(offline, 'pendingNotes').mockReturnValue(['two']);
    try {
      notes.applyChanges('v1', [], [{ id: 'two' }]);
      await settle();
      expect(notes.selectedID).toBe('two');
      expect(home()).toBeNull();
      expect(fx()).toBeNull();
      expect(toasts.list.map((t) => t.text).join(' ')).toContain('edições pendentes');
    } finally {
      spy.mockRestore();
    }
  });

  it('a dialog up when the note goes defers the explorer until it closes', async () => {
    await mountView();
    await openThroughExplorer('Two');
    uiState.helpOpen = true;
    await settle();
    notes.applyChanges('v1', [], [{ id: 'two' }]);
    await waitFor(home, 'backdrop');
    await settle();
    expect(fx()).toBeNull();
    uiState.helpOpen = false;
    await waitFor(fx, 'explorer once help closes');
  });

  it('H / L walk the notes opened before', async () => {
    await mountView();
    await openThroughExplorer('One');
    await openThroughExplorer('Two');
    await press('H');
    await waitFor(() => openTitle() === 'One', 'back');
    await press('L');
    await waitFor(() => openTitle() === 'Two', 'forward');
  });

  it('the legend follows: home, explorer', async () => {
    await mountView();
    await waitFor(fx, 'explorer');
    expect(legend()).toMatch(/direita/);
    expect(legend()).toMatch(/abaixo/);
    await press('Escape');
    expect(legend()).toMatch(/explorador/);
    expect(legend()).toMatch(/nova nota/);
    expect(legend()).toMatch(/início/);
  });

  it('narrow screens: the overlay is a full-height sheet', async () => {
    const mm = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes('max-width: 720px'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    try {
      await mountView();
      await waitFor(fx, 'explorer');
      expect(fx()!.classList.contains('sheet')).toBe(true);
      expect(target.querySelector<HTMLElement>('[data-testid="col-fx-cur"] [role="option"]')!.style.height).toBe('44px');
    } finally {
      window.matchMedia = mm;
    }
  });
});

describe('books float too', () => {
  beforeEach(() => {
    books.addCreated({ id: 'v2', name: 'Other', slug: 'other', created_by: 'u1', created_at: '', owner_user_id: 'u1' }, 'https://lumi.work.com#ana');
    books.setActive('v1');
  });

  it('gb opens Início with the cursor on the open book (no switcher, LUMI-144)', async () => {
    await mountView();
    await openThroughExplorer('One');
    forgetCursor();
    await chord('g', 'b');
    expect(books.homeOpen).toBe(true);
    expect(fx()).toBeNull();
    expect(homeKey()).toBe('b:v1');
    expect(target.querySelector('[data-testid="book-switcher"]')).toBeNull();
  });

  it('h at the explorer\'s book root opens Início on the open book', async () => {
    await mountView();
    await waitFor(fx, 'explorer');
    forgetCursor();
    await chord('g', 'h');
    await press('h');
    expect(books.homeOpen).toBe(true);
    expect(homeKey()).toBe('b:v1');
    expect(books.activeID).toBe('v1');
  });

  it('the book chip shows the book and opens Início, the account has its own chip; [ and ] still cycle', async () => {
    await mountView();
    await waitFor(fx, 'explorer');
    await press('Escape');
    const chip = target.querySelector<HTMLButtonElement>('[data-testid="book-chip"]')!;
    expect(chip.querySelector('.book-name')?.textContent).toBe('Vault');
    const acct = target.querySelector('[data-testid="account-chip"]')!;
    expect(acct.querySelector('.who')?.textContent).toBe('@analumi.work.com');
    expect(chip.hasAttribute('aria-expanded')).toBe(false);
    chip.click();
    expect(books.homeOpen).toBe(true);
    books.homeOpen = false;
    await settle();
    await press(']');
    expect(books.activeID).toBe('v2');
    await press('[');
    expect(books.activeID).toBe('v1');
  });

  it('a read-only book: the chip carries the seal (LUMI-165)', async () => {
    books.setCanEdit('v1', false);
    await mountView();
    await waitFor(fx, 'explorer');
    expect(target.querySelector('[data-testid="book-chip"] [data-testid="read-only-seal"]')).not.toBeNull();
    expect(target.querySelector('[data-testid="fx-crumbs"] [data-testid="read-only-seal"]')).not.toBeNull();
  });
});

describe('file operations run inside the overlay', () => {
  function serveMutable(): NoteSummary[] {
    const served = [...VAULT];
    serve(served);
    let n = 0;
    vi.mocked(api.createNote).mockImplementation(async (_v, input) => {
      const id = `new${++n}`;
      const created = note(id, `${id}.md`, input.title);
      served.unshift(created);
      return created;
    });
    vi.mocked(api.updateNote).mockImplementation(async (_v, id, input) => {
      const i = served.findIndex((x) => x.id === id);
      served[i] = { ...served[i], ...(input.path ? { path: input.path } : {}), ...(input.title ? { title: input.title } : {}) };
      return served[i];
    });
    vi.mocked(api.deleteNote).mockImplementation(async (_v, id) => {
      const i = served.findIndex((x) => x.id === id);
      served.splice(i, 1);
    });
    return served;
  }

  async function typePrompt(text: string): Promise<void> {
    const input = await waitFor(() => target.querySelector<HTMLInputElement>('.fx-input'), 'prompt input');
    expect(document.activeElement).toBe(input);
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    input.form!.requestSubmit();
    await settle();
  }

  it('a in the reader: the explorer opens at the note folder with the new-note prompt', async () => {
    serveMutable();
    await mountView();
    await openThroughExplorer('alpha', 'Inner');
    await press('a');
    await waitFor(fx, 'explorer');
    await typePrompt('Fresh');
    // The home reads the agenda through the same call, at its own pace.
    const created = () => vi.mocked(api.ops).mock.calls.filter((c) => (c[1] as Array<{ op: string }>)[0]?.op === 'note.create');
    await waitFor(() => created().length > 0, 'the new note');
    expect(created()).toHaveLength(1);
    expect(created()[0][1]).toEqual([{ op: 'note.create', args: { path: 'alpha/fresh.md', text: '', meta: { title: 'Fresh' }, rules: false } }]);
    expect(api.createNote).not.toHaveBeenCalled();
    expect(api.updateNote).not.toHaveBeenCalled();
  });

  it('r in the reader renames the open note', async () => {
    serveMutable();
    await mountView();
    await openThroughExplorer('One');
    await press('r');
    await typePrompt('Uno');
    await waitFor(() => vi.mocked(api.updateNote).mock.calls.length > 0, 'rename');
    expect(api.updateNote).toHaveBeenCalledWith('v1', 'one', { title: 'Uno' });
  });

  it('the reader context menu: Delete asks in the overlay; y deletes and the home returns', async () => {
    serveMutable();
    await mountView();
    await openThroughExplorer('Two');
    const reader = target.querySelector<HTMLElement>('.rendered')!;
    reader.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 }));
    await settle();
    const del = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((b) => b.textContent?.includes('Apagar'))!;
    del.click();
    await waitFor(() => target.querySelector('[data-testid="delete-confirm"]'), 'confirm');
    await press('y');
    await waitFor(() => vi.mocked(api.deleteNote).mock.calls.length > 0, 'delete');
    expect(api.deleteNote).toHaveBeenCalledWith('v1', 'two');
    await waitFor(home, 'home');
  });
});

describe('note splits (SPEC-PARTE2 §3)', () => {
  const panes = () => target.querySelectorAll('[data-testid="note-pane"]');

  it('Ctrl-w v splits the note, Ctrl-w l/h move between panes, Ctrl-w q closes', async () => {
    await mountView();
    await openThroughExplorer('Two');
    await win('v');
    await waitFor(() => panes().length === 1 && target.querySelector('[data-testid="pane-host"]'), 'split');
    expect(target.querySelector('[data-testid="primary-pane"]')).not.toBeNull();
    await waitFor(() => panes()[0].querySelector('.md-body')?.textContent?.includes('body of two'), 'pane body');
    await win('h');
    expect(target.querySelector('[data-testid="primary-pane"]')!.contains(document.activeElement)).toBe(true);
    await win('l');
    expect(panes()[0].contains(document.activeElement)).toBe(true);
    await win('q');
    await waitFor(() => panes().length === 0, 'closed');
    expect(target.querySelector('[data-testid="pane-host"]')).toBeNull();
  });

  it('Ctrl-w h right after a split stays: the late focus of the new pane does not pull it back', async () => {
    await mountView();
    await openThroughExplorer('Two');
    await win('v');
    await waitFor(() => panes().length === 1 && panes()[0].contains(document.activeElement), 'split');
    await win('h');
    const left = () => target.querySelector('[data-testid="primary-pane"]')!.contains(document.activeElement);
    await waitFor(left, 'the left pane');
    await new Promise((r) => setTimeout(r, 600)); // past the 450 ms refocus
    expect(left()).toBe(true);
  });

  it('Ctrl-v in the explorer opens in a vertical split; the layout is remembered per book', async () => {
    await mountView();
    await openThroughExplorer('Two');
    await press('-');
    await waitFor(fx, 'explorer');
    await press('k'); // One
    await ctrl('v');
    await waitFor(() => panes().length === 1, 'split');
    expect(fx()).toBeNull();
    const saved = JSON.parse(localStorage.getItem('lumi.panes.v1:v1') ?? 'null');
    expect(saved?.state?.root?.dir).toBe('row');
  });
});

describe('pane zoom, click-to-focus and mouse splits (SPEC-PARTE2 §3)', () => {
  const panes = () => target.querySelectorAll<HTMLElement>('[data-testid="note-pane"]');
  const cellHidden = (el: Element) => !!el.closest('.pane-cell')?.classList.contains('zoom-hide');
  async function twoPanes(): Promise<void> {
    await mountView();
    await openThroughExplorer('Two');
    await win('v');
    await waitFor(() => panes().length === 1, 'split');
  }

  it('Ctrl-w z zooms the focused pane (others hidden, not closed) and back; badges show', async () => {
    await twoPanes();
    await win('z');
    const primary = target.querySelector('[data-testid="primary-pane"]')!;
    await waitFor(() => cellHidden(primary), 'primary hidden');
    expect(panes().length).toBe(1);
    expect(cellHidden(panes()[0])).toBe(false);
    expect(panes()[0].querySelector('[data-testid="zoom-badge"]')).not.toBeNull();
    // The zoomed cell fills the split (flex-grow 1, not its 0.5 share).
    expect((panes()[0].closest('.pane-cell') as HTMLElement).style.flex).toMatch(/^1 1 0(px)?$/);
    expect(target.querySelector('[data-testid="status-zoom"]')).not.toBeNull();
    expect(target.querySelector('[data-testid="pane-divider"]')).toBeNull();
    await win('z');
    await waitFor(() => !cellHidden(primary), 'restored');
    expect(target.querySelector('[data-testid="status-zoom"]')).toBeNull();
    expect(target.querySelector('[data-testid="pane-divider"]')).not.toBeNull();
  });

  it('moving to another pane unzooms first; the header button and double-click toggle zoom', async () => {
    await twoPanes();
    (panes()[0].querySelector('[data-testid="pane-zoom"]') as HTMLButtonElement).click();
    await settle();
    expect(target.querySelector('[data-testid="status-zoom"]')).not.toBeNull();
    await win('h');
    expect(target.querySelector('[data-testid="status-zoom"]')).toBeNull();
    expect(target.querySelector('[data-testid="primary-pane"]')!.contains(document.activeElement)).toBe(true);
    panes()[0].querySelector('.pane-bar')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await settle();
    expect(target.querySelector('[data-testid="status-zoom"]')).not.toBeNull();
  });

  it('the first click in an unfocused pane focuses it and still performs the click', async () => {
    await twoPanes();
    await win('h');
    const pane = panes()[0];
    expect(pane.classList.contains('active')).toBe(false);
    const edit = pane.querySelector<HTMLButtonElement>('.pane-btn')!;
    edit.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    await settle();
    expect(panes()[0].classList.contains('active')).toBe(true);
    const onclick = vi.fn();
    edit.addEventListener('click', onclick);
    edit.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    edit.click();
    expect(onclick).toHaveBeenCalledTimes(1);
  });

  it('explorer rows: inline Open right / Open below, the same items in the menu, a clickable footer legend', async () => {
    await mountView();
    await openThroughExplorer('Two');
    await press('-');
    await waitFor(fx, 'explorer');
    const footer = target.querySelector('[data-testid="fx-footer"]')!;
    expect(footer.textContent).toMatch(/abrir/);
    expect(target.querySelector('[data-testid="fx-stat"]')?.textContent).toMatch(/itens?/);
    const right = target.querySelector<HTMLButtonElement>('[data-testid="col-fx-cur"] [data-testid="row-open-right"]')!;
    right.click();
    await waitFor(() => panes().length === 1, 'opened right');
    expect(fx()).toBeNull();
    await press('-');
    await waitFor(fx, 'explorer');
    const below = target.querySelector<HTMLButtonElement>('[data-testid="col-fx-cur"] [data-testid="row-open-below"]')!;
    below.click();
    await waitFor(() => panes().length === 2, 'opened below');
  });
});

describe('a 10k-note book', () => {
  it('the explorer renders a bounded window and jumps to the end quickly', async () => {
    const many: NoteSummary[] = [];
    for (let i = 0; i < 10_000; i++) {
      // 8000 in the root, the rest spread over 20 folders.
      many.push(i < 8000 ? note(`r${i}`, `r${i}.md`, `Root note ${i}`) : note(`f${i}`, `dir${i % 20}/f${i}.md`, `Note ${i}`));
    }
    serve(many);
    // CPU time of this process, not the clock: other work on the machine
    // does not count.
    const { process } = globalThis as unknown as { process: { cpuUsage(): { user: number; system: number } } };
    const cpu = (): number => { const c = process.cpuUsage(); return (c.user + c.system) / 1000; };
    const t0 = cpu();
    cmp = mount(VaultHomeView, { target });
    await waitFor(() => notes.list.length === 10_000 && !notes.loadingList, 'all pages', 15_000);
    await waitFor(() => fxRows().length > 0, 'rows');
    const mountMs = cpu() - t0;

    const lb = target.querySelector<HTMLElement>('[data-testid="col-fx-cur"]')!;
    expect(lb.querySelector('[role="option"]')!.getAttribute('aria-setsize')).toBe('8020');
    expect(fxRows().length).toBeLessThan(100);

    const t1 = cpu();
    await press('G');
    const jumpMs = cpu() - t1;
    expect(lb.getAttribute('aria-activedescendant')).toBe('fx-cur-8019');
    expect(document.getElementById('fx-cur-8019')).not.toBeNull();
    for (let i = 0; i < 20; i++) await press('k');
    expect(lb.getAttribute('aria-activedescendant')).toBe('fx-cur-7999');

    // Smoke bounds against O(n²) regressions, not a benchmark.
    expect(mountMs).toBeLessThan(5000);
    expect(jumpMs).toBeLessThan(1000);
  }, 120_000); // the bounds are CPU time; the clock is only a safety net
});
