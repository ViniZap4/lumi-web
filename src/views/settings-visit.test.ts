// @vitest-environment jsdom
//
// LUMI-362, the promise behind another book's settings: opening them opens
// that book (the one path, books.setActive), and nothing typed in the note
// left behind is lost, sent or not; Esc returns to that note, in the same
// mode, with the cursor where it was.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';

import { EditorView } from '@codemirror/view';
import VaultHomeView from './VaultHomeView.svelte';
import * as api from '../lib/api.ts';
import { vaults } from '../lib/vaults.svelte.ts';
import { notes } from '../lib/notes.svelte.ts';
import { accounts } from '../lib/accounts.svelte.ts';
import { books } from '../lib/books.svelte.ts';
import { useApiMocks } from '../test/account-client.ts';
import { fakeServer, flushMicrotasks } from '../test/fake-provider.ts';
import { ApiError } from '../lib/types.ts';
import * as Y from 'yjs';
import { editorPool } from '../lib/editor-boot.ts';
import SettingsHost from '../test/SettingsHost.svelte';
import { uiState } from '../lib/uistate.svelte.ts';
import { rememberScroll, scrollOf } from '../lib/book-home.ts';

vi.mock('y-websocket', async () => {
  const mod = await import('../test/fake-provider.ts');
  return { WebsocketProvider: mod.FakeProvider };
});

vi.mock('../lib/api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/api.ts')>()),
  listNotes: vi.fn(),
  getNoteContent: vi.fn(),
  applyNoteDiff: vi.fn(),
  createNoteWsTicket: vi.fn(),
  getNoteSnapshot: vi.fn(),
  getNote: vi.fn(),
  listVaultMembers: vi.fn(async () => []),
  listVaultRoles: vi.fn(async () => []),
  listVaultInvites: vi.fn(async () => []),
  listFederations: vi.fn(async () => []),
  listFederationInvites: vi.fn(async () => []),
  listFederatedMembers: vi.fn(async () => []),
}));

const BODY = '# Title\n\nhello world';
const SRV = 'https://lumi.work.com';
let target: HTMLElement;
let shell: Record<string, any> | null = null;
let screen: Record<string, any> | null = null;

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await flushMicrotasks();
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}
async function waitFor<T>(fn: () => T | null | undefined | false, label: string): Promise<T> {
  const end = Date.now() + 8000;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out waiting for ' + label);
    await settle();
  }
}
const cm = (): EditorView | null => {
  const el = target.querySelector<HTMLElement>('.cm-editor');
  return el ? EditorView.findFromDOM(el) : null;
};
async function openSettings(vault: string): Promise<void> {
  uiState.openBookSettings(undefined, vault);
  await waitFor(() => vaults.selectedID === vault && notes.vaultID === vault && document.activeElement?.getAttribute('role') === 'tab', 'the settings of ' + vault);
}
async function esc(): Promise<void> {
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  expect(uiState.settings).toBeNull();
  await waitFor(() => notes.vaultID === 'v1' && notes.selectedID === 'n1' && notes.content, 'the note');
}

beforeEach(async () => {
  fakeServer.reset();
  fakeServer.seed('n1/sync', BODY);
  vi.mocked(api.listNotes).mockImplementation((async (v: string) => ({
    notes: v === 'v1' ? [{ id: 'n1', vault_id: 'v1', path: 'n1.md', title: 'Note 1', created_at: '', updated_at: '' }, { id: 'n0', vault_id: 'v1', path: 'n0.md', title: 'Other', created_at: '', updated_at: '' }] : [{ id: 'm1', vault_id: 'v2', path: 'm1.md', title: 'M', created_at: '', updated_at: '' }],
    limit: 200, offset: 0,
  })) as any);
  vi.mocked(api.createNoteWsTicket).mockRejectedValue(new ApiError(404, { error: 'not_found' }));
  vi.mocked(api.getNoteContent).mockImplementation((async (v: string, id: string) => ({ id, vault_id: v, path: id + '.md', frontmatter: {}, body: BODY })) as any);
  vi.mocked(api.getNote).mockImplementation((async (v: string, id: string) => ({ id, vault_id: v, path: id + '.md', title: id, created_at: '', updated_at: '' })) as any);
  vi.mocked(api.getNoteSnapshot).mockImplementation((async () => {
    const d = fakeServer.doc('n1/sync');
    return { id: 'n1', path: 'n1.md', text: d.getText('content').toString(), vector_clock: btoa(String.fromCharCode(...Y.encodeStateVector(d))) };
  }) as any);
  await accounts.add({ server_url: SRV, username: 'ana', user_id: 'u1', display_name: 'Ana', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: false }, 'tk');
  useApiMocks(accounts.client(accounts.list[0].key), api);
  for (const v of ['v1', 'v2']) books.addCreated({ id: v, name: 'Book ' + v, slug: v, created_by: 'u1', created_at: '', owner_user_id: 'u1' }, SRV + '#ana');
  books.setActive('v1');
  target = document.body.appendChild(document.createElement('div'));
  shell = mount(VaultHomeView, { target });
  screen = mount(SettingsHost, { target });
  await waitFor(() => notes.vaultID === 'v1' && !notes.loadingList && notes.list.length === 2, 'notes');
  await notes.select('n1');
  await settle();
});
afterEach(async () => {
  if (screen) unmount(screen);
  if (shell) unmount(shell);
  screen = shell = null;
  uiState.closeSettings();
  editorPool.clear();
  target.remove();
  await notes.openVault(null);
  books.clear();
  for (const a of [...accounts.list]) await accounts.forget(a.key);
  vaults.clear();
});

async function edit(): Promise<EditorView> {
  (await waitFor(() => [...target.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Editar'), 'Editar')).click();
  return waitFor(cm, 'the editor');
}

describe("another book's settings", () => {
  it('text the server never got survives the visit, and reaches it later', async () => {
    const v = await edit();
    const p = fakeServer.providers.at(-1)!;
    p.disconnect();
    p.serverClose(1006);
    await settle();
    v.dispatch({ changes: { from: 0, insert: 'UNSENT ' }, selection: { anchor: 3 } });
    expect(fakeServer.text('n1/sync')).toBe(BODY); // nothing was sent
    await openSettings('v2');
    expect(cm()).toBeNull();
    await esc();
    const back = await waitFor(() => (cm()?.state.doc.toString().startsWith('UNSENT ') ? cm() : null), 'the text, back in the editor');
    await waitFor(() => back.state.selection.main.head === 3, 'the cursor');
    // The line comes back: the server gets it, once.
    // (connect() again each round, as y-websocket's backoff does).
    await waitFor(() => {
      for (const x of fakeServer.providers) if (!x.destroyed && !x.connected) x.connect();
      return fakeServer.text('n1/sync') === 'UNSENT ' + BODY;
    }, 'the server text');
  });

  it('text already sent is there too, and the editor comes back with its cursor', async () => {
    const v = await edit();
    v.dispatch({ changes: { from: 0, insert: 'SENT ' }, selection: { anchor: 7 } });
    await settle();
    await openSettings('v2');
    await esc();
    const back = await waitFor(cm, 'the editor');
    expect(back.state.doc.toString()).toBe('SENT ' + BODY);
    await waitFor(() => back.state.selection.main.head === 7, 'the cursor');
    expect(fakeServer.text('n1/sync')).toBe('SENT ' + BODY);
    expect(api.applyNoteDiff).not.toHaveBeenCalled();
  });

  it('a note being read comes back read, whatever "Ao abrir um livro" says', async () => {
    rememberScroll('v1', 'n1', 240);
    await openSettings('v2');
    expect(notes.selectedID).toBeNull(); // the other book opens calm
    await esc();
    expect(cm()).toBeNull();
    expect(target.querySelector('.crumb-note')?.textContent).toBe('Note 1');
    expect(scrollOf('v1', 'n1')).toBe(240);
  });
});
