// @vitest-environment jsdom
//
// The folder style picker (SPEC-CORES-TIPOS §7.5): h/l pick within a
// line, j/k switch lines, every folder row previews live (kind index),
// Enter writes once, Esc reverts, x clears, i toggles inheritance;
// people without vault.manage see why they cannot change it.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';

const h = vi.hoisted(() => ({ patches: [] as unknown[], canManage: true as boolean }));
vi.mock('../../lib/books.svelte.ts', () => ({
  books: {
    isReadOnly: () => false,
    clientForVault: () => ({
      request: async (_p: string, init?: { method?: string; body?: { explorer?: { folders?: unknown[] } } }) => {
        if (init?.method === 'PATCH') h.patches.push(init.body);
        return { explorer: { folders: init?.body?.explorer?.folders ?? [] } };
      },
    }),
  },
}));
vi.mock('../../lib/auth.svelte.ts', () => ({ auth: { user: { id: 'u1' } } }));
vi.mock('../../lib/vaultmembers.svelte.ts', () => ({
  vaultMembers: { vaultID: 'v1', loading: false, members: [{ user_id: 'u1' }], openVault: async () => {}, userHasCapability: () => h.canManage },
}));

import FolderStylePicker from './FolderStylePicker.svelte';
import { kinds } from '../../lib/kind-index.svelte.ts';

let target: HTMLElement;
let cmp: Record<string, unknown> | null = null;
let closed: Array<string | undefined> = [];

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await Promise.resolve();
    await tick();
  }
  flushSync();
}
function render(path = 'Projetos'): HTMLElement {
  cmp = mount(FolderStylePicker, { target, props: { vaultID: 'v1', path, name: path.split('/').pop()!, onclose: (m?: string) => closed.push(m) } });
  flushSync();
  return target.querySelector<HTMLElement>('[data-testid="folder-style-picker"]')!;
}
function key(el: HTMLElement, k: string): void {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  flushSync();
}

beforeEach(() => {
  h.patches = [];
  h.canManage = true;
  closed = [];
  kinds.forget();
  kinds.configure('v1', { explorer: { folders: [{ path: 'Projetos', tone: 'primary', icon: 'folder.star' }] } });
  target = document.createElement('div');
  document.body.appendChild(target);
});
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
});

describe('FolderStylePicker', () => {
  it('l previews the next tone on every row; Esc reverts without a write', async () => {
    const el = render();
    expect(el.querySelector('[data-testid="fs-tones"] [aria-checked="true"]')?.getAttribute('data-tone')).toBe('primary');
    key(el, 'l');
    expect(kinds.styleOf('v1', 'Projetos/Sub', true).tone).toBe('secondary');
    key(el, 'Escape');
    expect(closed).toEqual([undefined]);
    unmount(cmp!);
    cmp = null;
    expect(kinds.styleOf('v1', 'Projetos/Sub', true).tone).toBe('primary');
    expect(h.patches).toHaveLength(0);
  });

  it('j moves to the icon line; Enter writes the whole list once', async () => {
    const el = render();
    key(el, 'j');
    key(el, 'l');
    key(el, 'i');
    key(el, 'Enter');
    await settle();
    expect(h.patches).toEqual([{ explorer: { folders: [{ path: 'Projetos', tone: 'primary', icon: 'folder.archive', inherit: false }] } }]);
    expect(closed[0]).toMatch(/Projetos/);
    expect(kinds.folders('v1')[0].icon).toBe('folder.archive');
  });

  it('x clears the style (one write removing the entry)', async () => {
    const el = render();
    key(el, 'x');
    await settle();
    expect(h.patches).toEqual([{ explorer: { folders: [] } }]);
  });

  it('a new folder gets an entry; without vault.manage it only explains', async () => {
    let el = render('Notas');
    key(el, 'l');
    key(el, 'Enter');
    await settle();
    expect(h.patches.at(-1)).toEqual({ explorer: { folders: [{ path: 'Projetos', tone: 'primary', icon: 'folder.star' }, { path: 'Notas', tone: 'ink' }] } });
    unmount(cmp!);
    h.patches = [];
    h.canManage = false;
    el = render('Projetos');
    expect(target.querySelector('[data-testid="fs-denied"]')?.textContent).toBe('Só quem administra o livro muda o estilo das pastas');
    key(el, 'l');
    key(el, 'Enter');
    await settle();
    expect(h.patches).toHaveLength(0);
  });
});
