// @vitest-environment jsdom
//
// Cross-book panes (SPEC-PARTE2 §3.1): Início / the calendar `o` on
// another book's note opens it in a pane beside the current book's note,
// without leaving the current book. The pane shows a book chip, loads
// and resolves its links in its own book, saves its vault with the
// layout, and `Ctrl-w o` on it opens that book instead.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';

vi.mock('../lib/dates/settings-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/dates/settings-api.ts')>()),
  getBookSettings: vi.fn(async () => ({})),
}));
vi.mock('../lib/api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api.ts')>();
  return { ...actual, listNotes: vi.fn(), getNoteContent: vi.fn() };
});

import VaultHomeView from './VaultHomeView.svelte';
import * as api from '../lib/api.ts';
import { vaults } from '../lib/vaults.svelte.ts';
import { notes, PAGE_SIZE } from '../lib/notes.svelte.ts';
import { accounts } from '../lib/accounts.svelte.ts';
import { books } from '../lib/books.svelte.ts';
import { uiState } from '../lib/uistate.svelte.ts';
import { toasts } from '../lib/toasts.svelte.ts';
import { foreignNotes } from '../lib/foreign-notes.svelte.ts';
import { LAST_NOTE_KEY } from '../lib/book-home.ts';
import { editorSettings } from '../lib/editor-settings.svelte.ts';
import type { NoteSummary } from '../lib/types.ts';

const proto = Element.prototype as unknown as Record<string, unknown>;
proto.getAnimations ??= () => [];

const note = (vault: string, id: string, path: string, title = id): NoteSummary => ({
  id, vault_id: vault, path, title, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
});

const LISTS: Record<string, NoteSummary[]> = {
  v1: [note('v1', 'one', 'one.md', 'One'), note('v1', 'two', 'two.md', 'Two')],
  // `two.md` exists in both books: a link in the other book must not
  // land on this book's Two.
  v2: [note('v2', 'far', 'far.md', 'Far'), note('v2', 'sib', 'two.md', 'Sibling')],
};
const BODIES: Record<string, string> = {
  'v1/one': '# One\n\nhome',
  'v1/two': '# Two\n\nhome two',
  'v2/far': '# Far\n\nsee [the sibling](two.md)',
  'v2/sib': '# Sibling\n\nother book',
};

let target: HTMLElement;
let cmp: Record<string, unknown> | null = null;

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}
async function waitFor<T>(fn: () => T | null | undefined | false, label: string, ms = 5000): Promise<T> {
  const deadline = Date.now() + ms;
  for (let i = 0; i < 100 || Date.now() < deadline; i++) {
    const v = fn();
    if (v) return v;
    await settle();
  }
  throw new Error(`timed out waiting for ${label}`);
}
async function press(key: string, o: KeyboardEventInit = {}): Promise<void> {
  const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...o });
  (document.activeElement && document.activeElement !== document.body ? document.activeElement : window).dispatchEvent(ev);
  await settle();
}

const panes = () => target.querySelectorAll<HTMLElement>('[data-testid="note-pane"]');
const chip = () => panes()[0]?.querySelector('[data-testid="pane-book-chip"]')?.textContent?.trim() ?? null;
const paneName = () => panes()[0]?.querySelector('.pane-name')?.textContent ?? null;

beforeEach(async () => {
  try { localStorage.clear(); } catch { /* none */ }
  vi.mocked(api.listNotes).mockImplementation(async (v, o = {}) => {
    const all = LISTS[v] ?? [];
    const off = o.offset ?? 0;
    const lim = Math.min(o.limit ?? 50, PAGE_SIZE);
    return { notes: all.slice(off, off + lim), limit: lim, offset: off };
  });
  vi.mocked(api.getNoteContent).mockImplementation(async (v, id) => ({
    id, vault_id: v, path: LISTS[v]?.find((n) => n.id === id)?.path ?? `${id}.md`, frontmatter: {}, body: BODIES[`${v}/${id}`] ?? '',
  }));
  await accounts.add(
    { server_url: 'https://lumi.work.com', username: 'ana', user_id: 'u1', display_name: 'Ana', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: false },
    'tk',
  );
  books.addCreated({ id: 'v1', name: 'Casa', slug: 'casa', created_by: 'u1', created_at: '', owner_user_id: 'u1' }, 'https://lumi.work.com#ana');
  books.addCreated({ id: 'v2', name: 'Trabalho', slug: 'trabalho', created_by: 'u1', created_at: '', owner_user_id: 'u1' }, 'https://lumi.work.com#ana');
  books.setActive(books.bookForVault('v1')!.id);
  localStorage.setItem(LAST_NOTE_KEY + 'v1', 'one');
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
  foreignNotes.clear();
  uiState.pendingNote = null;
  uiState.pendingDates = null;
  books.homeOpen = false;
  editorSettings.update({ onBookOpen: 'root' });
});

async function openBeside(): Promise<void> {
  uiState.pendingNote = { vault: 'v1', beside: { vault: 'v2', note: 'far' } };
  cmp = mount(VaultHomeView, { target });
  await waitFor(() => panes().length === 1 && paneName() === 'Far', 'cross-book pane');
}

describe('cross-book panes (SPEC-PARTE2 §3.1)', () => {
  it('opens beside the current book’s note, with a book chip; the book stays', async () => {
    await openBeside();
    expect(vaults.selectedID).toBe('v1');
    expect(notes.selectedID).toBe('one');
    expect(target.querySelector('[data-testid="primary-pane"]')).not.toBeNull();
    expect(chip()).toBe('Trabalho');
    await waitFor(() => panes()[0].querySelector('.md-body')?.textContent?.includes('see the sibling'), 'far body');
    expect(api.getNoteContent).toHaveBeenCalledWith('v2', 'far', undefined);
    // The layout is saved with the pane's vault.
    const saved = JSON.parse(localStorage.getItem('lumi.panes.v1:v1') ?? 'null');
    const leaves = saved.state.root.children as Array<{ note: string; vault?: string }>;
    expect(leaves.map((l) => [l.note, l.vault ?? null])).toEqual([['one', null], ['far', 'v2']]);
  });

  it('a link inside the pane resolves in its own book and stays there', async () => {
    await openBeside();
    const a = await waitFor(() => panes()[0].querySelector<HTMLAnchorElement>('.md-body a[href="two.md"]'), 'link');
    a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    await waitFor(() => paneName() === 'Sibling', 'sibling in the pane');
    expect(chip()).toBe('Trabalho');
    expect(vaults.selectedID).toBe('v1');
    expect(notes.selectedID).toBe('one');
  });

  it('the saved layout restores the cross-book pane when the book reopens', async () => {
    await openBeside();
    unmount(cmp!);
    cmp = null;
    await notes.openVault(null);
    editorSettings.update({ onBookOpen: 'last_note' });
    cmp = mount(VaultHomeView, { target });
    await waitFor(() => panes().length === 1 && paneName() === 'Far' && chip() === 'Trabalho', 'restored pane');
    expect(notes.selectedID).toBe('one');
  });

  it('Ctrl-w o on the cross-book pane opens that book on the note', async () => {
    await openBeside();
    panes()[0].querySelector<HTMLElement>('[data-pane-reader]')?.focus();
    await settle();
    await press('w', { ctrlKey: true });
    await press('o');
    await waitFor(() => books.active?.vault_id === 'v2', 'other book active');
    await waitFor(() => vaults.selectedID === 'v2' && notes.selectedID === 'far', 'far open in its book');
  });
});
