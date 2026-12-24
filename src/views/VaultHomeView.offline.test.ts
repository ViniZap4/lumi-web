// @vitest-environment jsdom
//
// End to end in the view: a note edited once online gets a persisted
// replica; after "going offline" (REST + socket unreachable) the same
// note opens editable from that replica, the status bar says "Pending
// sync…" after an edit, and creating/deleting notes is disabled.

import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { wipeAll } from '../test/wipe-all.ts';
import { mount, unmount, flushSync, tick } from 'svelte';

vi.mock('y-websocket', async () => {
  const mod = await import('../test/fake-provider.ts');
  return { WebsocketProvider: mod.FakeProvider };
});

vi.mock('../lib/api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api.ts')>();
  return {
    ...actual,
    listNotes: vi.fn(),
    getNoteContent: vi.fn(),
    getNoteSnapshot: vi.fn(),
    getNoteStateVector: vi.fn(),
    getNote: vi.fn(),
    createNoteWsTicket: vi.fn(),
  };
});

// The shell's controllers, to put on screen what a key or a hover would.
let shell: import('./vault/workspace.svelte.ts').Workspace;
vi.mock('./vault/workspace.svelte.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./vault/workspace.svelte.ts')>();
  return {
    ...actual,
    Workspace: class extends actual.Workspace {
      constructor() {
        super();
        shell = this;
      }
    },
  };
});

import * as Y from 'yjs';
import VaultHomeView from './VaultHomeView.svelte';
import * as api from '../lib/api.ts';
import { vaults } from '../lib/vaults.svelte.ts';
import { notes } from '../lib/notes.svelte.ts';
import { accounts } from '../lib/accounts.svelte.ts';
import { books } from '../lib/books.svelte.ts';
import { editorPool, page as tab } from '../lib/editor-boot.ts';
import { uiState } from '../lib/uistate.svelte.ts';
import { sync } from '../lib/sync.svelte.ts';
import { offline } from '../lib/offline.svelte.ts';
import { useApiMocks } from '../test/account-client.ts';
import { panel } from '../lib/panel.svelte.ts';
import { fakeServer, flushMicrotasks } from '../test/fake-provider.ts';
import { ApiError } from '../lib/types.ts';

const BODY = 'hello world';
const NOTE = { id: 'n1', vault_id: 'v1', path: 'n1.md', title: 'Note 1', created_at: '2026-11-01T00:00:00Z', updated_at: '' };
const net = () => new ApiError(0, { error: 'network_error' });

let target: HTMLElement;
let cmp: Record<string, any> | null = null;

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await flushMicrotasks();
    await tick();
    await new Promise((r) => setTimeout(r, 2));
  }
  flushSync();
}

// Returns as soon as it holds; the deadline is only for a wait that never ends.
async function waitFor<T>(fn: () => T | null | undefined | false, label: string, ms = 15_000): Promise<T> {
  const deadline = Date.now() + ms;
  for (let i = 0; i < 100 || Date.now() < deadline; i++) {
    const v = fn();
    if (v) return v;
    await settle();
  }
  throw new Error(`timed out waiting for ${label}`);
}

const findButton = (text: string) =>
  Array.from(target.querySelectorAll('button')).find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;

function online(): void {
  // Nothing is proven, unless a test says so.
  vi.mocked(api.getNoteStateVector).mockRejectedValue(net());
  vi.mocked(api.listNotes).mockResolvedValue({ notes: [NOTE], limit: 200, offset: 0 } as any);
  vi.mocked(api.getNoteContent).mockResolvedValue({ id: 'n1', vault_id: 'v1', path: 'n1.md', frontmatter: {}, body: BODY });
  vi.mocked(api.getNote).mockResolvedValue(NOTE as any);
  vi.mocked(api.getNoteSnapshot).mockImplementation(async () => {
    const d = fakeServer.doc('n1/sync');
    const sv = Y.encodeStateVector(d);
    return { id: 'n1', path: 'n1.md', text: d.getText('content').toString(), vector_clock: btoa(String.fromCharCode(...sv)) };
  });
}

function goOffline(): void {
  vi.mocked(api.listNotes).mockRejectedValue(net());
  vi.mocked(api.getNoteContent).mockRejectedValue(net());
  vi.mocked(api.getNote).mockRejectedValue(net());
  vi.mocked(api.getNoteSnapshot).mockRejectedValue(net());
  vi.mocked(api.createNoteWsTicket).mockRejectedValue(net());
  offline.browserOnline = false;
}

// Compiled up front: the waits below cover the app, not the compiler.
beforeAll(async () => {
  await Promise.all([
    import('../components/NoteEditor.svelte'),
    import('../components/FloatingExplorer.svelte'),
  ]);
}, 120_000);

beforeEach(async () => {
  fakeServer.reset();
  fakeServer.seed('n1/sync', BODY);
  online();
  vi.mocked(api.createNoteWsTicket).mockRejectedValue(new ApiError(404, { error: 'not_found' }));
  offline.browserOnline = true;
  notes.offlineHooks = offline;
  await accounts.add(
    { server_url: 'https://lumi.work.com', username: 'ana', user_id: 'u1', display_name: 'Ana', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: true },
    'tk',
  );
  useApiMocks(accounts.client(accounts.list[0].key), api);
  books.addCreated({ id: 'v1', name: 'Vault', slug: 'vault', created_by: 'u1', created_at: '', owner_user_id: 'u1' }, 'https://lumi.work.com#ana');
  books.setActive('v1');
  target = document.createElement('div');
  document.body.appendChild(target);
});

afterEach(async () => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
  editorPool.clear(); // what a test left unsent is not the next one's
  offline.held = [];
  offline.open = [];
  await notes.openVault(null);
  await wipeAll(offline.store);
  books.clear();
  for (const a of [...accounts.list]) await accounts.forget(a.key);
  vaults.clear();
});

describe('offline editing in the view', () => {
  it('reopens a note from its replica, editable while offline, and reports pending', async () => {
    // 1. Online: open, edit once → replica persisted after Step2.
    cmp = mount(VaultHomeView, { target });
    await settle();
    await waitFor(() => notes.list.length > 0 && !notes.loadingList, 'notes');
    await notes.select('n1');
    await settle();
    (await waitFor(() => findButton('Editar'), 'Edit')).click();
    await waitFor(() => target.querySelector('.cm-content'), 'editor online');
    findButton('Concluir')!.click();
    await settle();
    let reps = 0;
    for (let i = 0; i < 50 && reps === 0; i++) {
      reps = (await offline.store.listReplicas()).length;
      if (!reps) await settle();
    }
    expect(reps).toBe(1);
    unmount(cmp);
    cmp = null;
    await notes.openVault(null);
    await settle();

    // 2. Reload while offline.
    goOffline();
    cmp = mount(VaultHomeView, { target });
    await waitFor(() => notes.list.length === 1 && notes.stale, 'cached list');
    expect(target.querySelector('[data-testid="list-stale"]')).not.toBeNull();
    await notes.select('n1');
    await waitFor(() => target.querySelector('[data-testid="content-stale"]'), 'replica preview');
    expect(target.querySelector<HTMLButtonElement>('button[aria-label="Apagar nota"]')!.disabled).toBe(true);
    expect(target.querySelector<HTMLButtonElement>('button[aria-label="Nova nota"]')!.disabled).toBe(true);

    (await waitFor(() => findButton('Editar'), 'Edit offline')).click();
    const content = await waitFor(() => target.querySelector<HTMLElement>('.cm-content'), 'editor offline');
    expect(content.textContent).toBe(BODY);
    expect(target.querySelector('[data-testid="editor-syncing"]')).toBeNull();

    const s = sync.editor!.session;
    expect(s.restored).toBe(true);
    s.ytext.insert(BODY.length, '!');
    await settle();
    expect(target.querySelector('[data-testid="editor-sync-state"]')!.textContent!.trim()).toBe('Sincronização pendente…');
    expect(sync.statusOf(books.active!).pending).toBe(true);
    expect(fakeServer.text('n1/sync')).toBe(BODY); // nothing sent while offline
  });

  it('says "saved" only once the server is known to have the edits, not because the connection is up', async () => {
    cmp = mount(VaultHomeView, { target });
    await waitFor(() => notes.list.length > 0 && !notes.loadingList, 'notes');
    await notes.select('n1');
    await settle();
    (await waitFor(() => findButton('Editar'), 'Edit')).click();
    await waitFor(() => target.querySelector('.cm-content'), 'editor online');
    const says = () => target.querySelector('[data-testid="editor-sync-state"]')?.textContent?.trim();
    await waitFor(() => says() === 'Salvo ao vivo', 'nothing typed yet');
    // The server has them, and its answer is held back.
    let answer = (): void => {};
    const held = new Promise<void>((r) => (answer = r));
    vi.mocked(api.getNoteStateVector).mockImplementation(async () => {
      await held;
      return { id: 'n1', crdt_epoch: null, state_vector: btoa(String.fromCharCode(...Y.encodeStateVector(fakeServer.doc('n1/sync')))) };
    });
    const s = sync.editor!.session;
    s.ytext.insert(BODY.length, '!');
    await settle();
    expect([s.liveSynced, s.pending, s.unsent, says()]).toEqual([true, false, true, 'Ao vivo, salvando…']);
    expect(fakeServer.text('n1/sync')).toBe(BODY + '!');
    answer();
    await waitFor(() => !s.unsent, 'the proof');
    await settle();
    expect(says()).toBe('Salvo ao vivo');
  });

  const expire = () => accounts.markNeedsLogin(accounts.list[0].key);
  /** The open note's text (the explorer over it has a preview of its own). */
  const page = () => [...target.querySelectorAll('.md-body')].find((e) => !e.closest('.fx'));
  const message = () => target.querySelector('[data-testid="book-needs-login"]');

  it('session expired while reading: the note leaves the screen, one line asks to sign in, nothing says the note is gone', async () => {
    cmp = mount(VaultHomeView, { target });
    await waitFor(() => notes.list.length > 0 && !notes.loadingList, 'notes');
    await notes.select('n1');
    await waitFor(() => page()?.textContent?.includes(BODY), 'the text');
    expire();
    await settle();
    expect(message()!.querySelector('p')!.textContent).toBe('Sua sessão expirou.');
    expect(findButton('Entrar de novo')).toBeTruthy();
    expect(message()!.classList.contains('placeholder')).toBe(true);
    expect(page()).toBeUndefined();
    expect(target.textContent).not.toContain('apagada ou movida');
  });

  it('session expired while editing: says where the unsent text is, and "on this device" only when it is', async () => {
    cmp = mount(VaultHomeView, { target });
    await waitFor(() => notes.list.length > 0 && !notes.loadingList, 'notes');
    await notes.select('n1');
    (await waitFor(() => findButton('Editar'), 'Edit')).click();
    await waitFor(() => target.querySelector('.cm-content'), 'editor');
    const s = sync.editor!.session;
    await waitFor(() => s.canStore, 'the store');
    goOffline();
    for (const p of fakeServer.providers) p.serverClose();
    s.ytext.insert(BODY.length, '!');
    await waitFor(() => s.pending && !s.atRisk, 'the edit stored, not sent');
    expire();
    await settle();
    // The store tells which notes wait a moment after the editor closed.
    await waitFor(() => message()?.querySelector('p')!.textContent === 'Sua sessão expirou. O que você escreveu está guardado neste aparelho.', 'the words');
    expect(page()).toBeUndefined();
    // An ended session keeps nothing on this device: no such promise.
    books.endAccount(accounts.list[0].key);
    await settle();
    expect(message()!.querySelector('p')!.textContent).toBe('Sua sessão expirou.');
  });

  it('session expired: what only this tab holds is said so', async () => {
    cmp = mount(VaultHomeView, { target });
    await waitFor(() => notes.list.length > 0 && !notes.loadingList, 'notes');
    expire();
    // The store refused it (private window, full disk): the tab holds it.
    offline.held = [offline.scopeOfAccount(accounts.list[0])];
    await settle();
    expect(message()!.querySelector('p')!.textContent).toBe('Sua sessão expirou. O que ainda não foi enviado está só nesta aba. Não a feche.');
  });

  describe('LGPD: nothing over the page shows the book when the account must sign in', () => {
    const over = {
      explorer: { on: () => shell.explorer.open(), at: '.fx' },
      'hover card': {
        on: () => (shell.hover.current = { target: { kind: 'note', noteID: 'n1' }, anchor: { left: 0, top: 0, bottom: 0, right: 0 }, keyboard: true, leaf: 'x', vault: 'v1' } as never),
        at: '.hover-card',
      },
      'link dialog': {
        on: () => (shell.links.dialog = { kind: 'moveAll', label: 'Note 1', links: 1, notes: 1, busy: false, error: null, resolve: () => {} }),
        at: '[role="dialog"]:not(.fx):not(.hover-card), dialog',
      },
      'template dialog': { on: () => (shell.templates.dialog = { mode: 'new', folder: '', vaultID: 'v1' }), at: '[data-testid="template-dialog"]' },
      'context menu': { on: () => (shell.cmd.menu = { x: 1, y: 1, title: 'Note 1', entry: null, link: { raw: 'Note 1', fromPath: 'n1.md' } }), at: '[role="menu"]' },
      'side panel': { on: () => panel.show({ vault: 'v1', noteID: 'n1', path: 'n1.md', title: 'Note 1' }), at: '[data-testid="side-panel"]' },
    };
    const ends = {
      'needs sign-in': () => expire(),
      ended: () => (expire(), books.endAccount(accounts.list[0].key)),
    };
    afterEach(() => panel.close());
    const opened = async (o: { on: () => void; at: string }) => {
      cmp = mount(VaultHomeView, { target });
      await waitFor(() => notes.list.length > 0 && !notes.loadingList, 'notes');
      await notes.select('n1');
      await waitFor(() => page(), 'the text');
      if (shell.explorer.fx) shell.explorer.close();
      await settle();
      o.on();
      await waitFor(() => document.querySelector(o.at), 'it open');
    };

    for (const [name, o] of Object.entries(over))
      for (const [end, go] of Object.entries(ends))
        it(`${name}, ${end}: closes, does not open again, the keyboard is on "Entrar de novo"`, async () => {
          await opened(o);
          go();
          await settle();
          expect(document.querySelector(o.at)).toBeNull();
          expect(document.body.textContent).not.toContain(BODY);
          expect(document.activeElement).toBe(findButton('Entrar de novo'));
          o.on();
          await settle();
          expect(document.querySelector(o.at)).toBeNull();
          expect(document.activeElement).toBe(findButton('Entrar de novo'));
        });

    it('the top bar and the palette show no title; the commands stay', async () => {
      await opened(over.explorer);
      expect(target.querySelector('[data-testid="breadcrumb"]')).not.toBeNull();
      expire();
      await settle();
      expect(target.querySelector('[data-testid="breadcrumb"]')).toBeNull();
      shell.cmd.paletteMode = 'all';
      await waitFor(() => document.querySelector('[role="combobox"], .palette input'), 'the palette');
      await settle();
      expect(document.body.textContent).not.toContain('Note 1');
      expect(document.body.textContent).toContain('Trocar de livro');
    });

    it("another account's book stays usable, explorer included", async () => {
      await opened(over.explorer);
      await accounts.add(
        { server_url: 'https://other.example', username: 'bia', user_id: 'u2', display_name: 'Bia', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: true },
        'tk9',
      );
      const other = accounts.list.find((a) => a.username === 'bia')!.key;
      accounts.markNeedsLogin(other);
      books.endAccount(other);
      await settle();
      expect(shell.locked).toBe(false);
      expect(document.querySelector('.fx')).not.toBeNull();
      expect(page()!.textContent).toContain(BODY);
    });

    it("a panel and a card with another account's note close when that account must sign in", async () => {
      await opened(over['side panel']);
      await accounts.add(
        { server_url: 'https://other.example', username: 'bia', user_id: 'u2', display_name: 'Bia', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: true },
        'tk9',
      );
      const other = accounts.list.find((a) => a.username === 'bia')!.key;
      books.addCreated({ id: 'v2', name: 'Other', slug: 'other', created_by: 'u2', created_at: '', owner_user_id: 'u2' }, other);
      books.setActive('v1');
      panel.show({ vault: 'v2', noteID: 'x', path: 'x.md', title: 'Hers' });
      over['hover card'].on();
      shell.hover.current = { ...shell.hover.current!, vault: 'v2' };
      await settle();
      expect(panel.open).toBe(true);
      accounts.markNeedsLogin(other);
      await settle();
      expect(panel.open).toBe(false);
      expect(shell.hover.current).toBeNull();
      expect(shell.locked).toBe(false);
      expect(page()!.textContent).toContain(BODY);
    });

    it('keys, commands and the button do not open the explorer over it', async () => {
      const key = (k: string) => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      await opened(over.explorer);
      shell.explorer.close();
      await settle();
      key('-');
      await waitFor(() => document.querySelector('.fx'), 'the explorer, by its key');
      expire();
      await settle();
      for (const go of [() => key('-'), () => (key(' '), key('e')), () => shell.cmd.runExLine('explore'), () => target.querySelector<HTMLElement>('[data-testid="explorer-button"]')!.click(), () => key('/')]) {
        go();
        await settle();
        expect(shell.explorer.fx).toBeNull();
        expect(document.querySelector('.fx')).toBeNull();
      }
    });

    it('signed in again: the explorer opens as before', async () => {
      await opened(over.explorer);
      expire();
      await settle();
      expect(document.querySelector('.fx')).toBeNull();
      await accounts.add({ ...accounts.list[0] } as never, 'tk2');
      await waitFor(() => !shell.locked, 'signed in');
      shell.explorer.open();
      await waitFor(() => document.querySelector('.fx'), 'the explorer');
    });
  });

  describe('signed in again after the session expired (A-102)', () => {
    const reload = vi.spyOn(tab, 'reload').mockImplementation(() => {});
    beforeEach(() => reload.mockClear());
    afterEach(() => (uiState.accountModal = null));
    const old = () => ({ ...accounts.list.find((a) => a.username === 'ana')! });
    /** Expired: the list answers 401 as well, which is the dead end. */
    const dead = async () => {
      cmp = mount(VaultHomeView, { target });
      await waitFor(() => notes.list.length > 0 && !notes.loadingList, 'notes');
      await notes.select('n1');
      await waitFor(() => page(), 'the text');
      expire();
      vi.mocked(api.listNotes).mockRejectedValue(new ApiError(401, { error: 'unauthorized' }));
      await notes.refresh();
      await settle();
      expect(message()).not.toBeNull();
      expect(reload).not.toHaveBeenCalled();
    };
    const signIn = async () => {
      uiState.openSignIn('https://lumi.work.com', 'ana');
      await accounts.add(old() as never, 'tk2');
      await settle();
      expect(reload).not.toHaveBeenCalled(); // not before the dialog is done
      uiState.closeAccountModal();
      await settle();
    };

    it('starts the page over, once', async () => {
      await dead();
      await signIn();
      expect(reload).toHaveBeenCalledTimes(1);
      online();
      await notes.refresh();
      await settle();
      expect(reload).toHaveBeenCalledTimes(1);
    });

    it('a new 401 shows the placeholder and starts nothing over', async () => {
      await dead();
      await signIn();
      reload.mockClear();
      expire();
      await settle();
      expect(message()).not.toBeNull();
      expect(reload).not.toHaveBeenCalled();
      expect(findButton('Entrar de novo')).toBeTruthy();
    });

    it('not over text that is only in this tab: a button, and where the text is', async () => {
      await dead();
      offline.held = [offline.scopeOfAccount(accounts.list[0])];
      await signIn();
      expect(reload).not.toHaveBeenCalled();
      expect(target.textContent).toContain('está só nesta aba. Não a feche.');
      expect(target.textContent).not.toContain('Entre novamente');
      // Enter right after signing in must not reload over it.
      const at = document.activeElement as HTMLElement;
      expect(at.textContent).toContain('Não a feche');
      at.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await settle();
      expect(reload).not.toHaveBeenCalled();
      const again = findButton('Recarregar mesmo assim')!;
      expect(again.classList.contains('primary')).toBe(false);
      again.click();
      expect(reload).toHaveBeenCalledTimes(1);
    });

    it('a session that a reload would lose (plain http): no reload, the list and the note load', async () => {
      await dead();
      online();
      const real = globalThis.crypto;
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) });
      try {
        await signIn();
        await waitFor(() => page()?.textContent?.includes(BODY), 'the text');
      } finally {
        vi.unstubAllGlobals();
        warn.mockRestore();
      }
      expect(notes.listError).toBeNull();
      expect(reload).not.toHaveBeenCalled();
      expect(message()).toBeNull();
    });

    it('the dialog closed before the session is stored: no reload until it is', async () => {
      await dead();
      uiState.openSignIn('https://lumi.work.com', 'ana');
      const p = accounts.add(old() as never, 'tk2');
      uiState.closeAccountModal();
      flushSync();
      await tick();
      expect(accounts.list[0].status).toBe('ok');
      expect(accounts.stored[accounts.list[0].key]).toBeUndefined();
      expect(reload).not.toHaveBeenCalled();
      await p;
      await settle();
      expect(reload).toHaveBeenCalledTimes(1);
    });

    it('another person signs in: the first one stays signed out, nothing starts over', async () => {
      await dead();
      await accounts.add(
        { server_url: 'https://lumi.work.com', username: 'bia', user_id: 'u2', display_name: 'Bia', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: true },
        'tk9',
      );
      await settle();
      expect(reload).not.toHaveBeenCalled();
      expect(message()).not.toBeNull();
      expect(document.body.textContent).not.toContain(BODY);
    });
  });
});
