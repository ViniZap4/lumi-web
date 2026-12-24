// @vitest-environment jsdom
//
// "Sair de @user neste navegador" in the books selector: what it says before
// it erases, and what it downloads at the click. And the line shown when the
// server ends the session (OfflineRescueBanner).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount, type Component } from 'svelte';
import OfflineRescueBanner from '../components/OfflineRescueBanner.svelte';
import VaultCreateModal from '../components/VaultCreateModal.svelte';
import VaultsView from './VaultsView.svelte';
import { accounts, type Account } from '../lib/accounts.svelte.ts';
import { books } from '../lib/books.svelte.ts';
import { uiState } from '../lib/uistate.svelte.ts';
import { vaults } from '../lib/vaults.svelte.ts';
import { setLocale } from '../lib/i18n/core.svelte.ts';
import * as offlineModule from '../lib/offline.svelte.ts';
import { offline } from '../lib/offline.svelte.ts';
import { withheldKey } from '../lib/offline-store.ts';

const S = 'https://a.example';
const at = '2026-01-01T00:00:00Z';
const ANA: Account = { key: `${S}#ana`, server_url: S, username: 'ana', user_id: 'u-ana', display_name: 'ana', added_at: at, expires_at: null, remember: true, status: 'ok', statusReason: null };

let cmp: Record<string, unknown> | null = null;
let target: HTMLElement;
const settle = async () => {
  for (let i = 0; i < 8; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 2));
  }
  flushSync();
};
async function show(C: unknown): Promise<void> {
  cmp = mount(C as Component, { target });
  await settle();
}
const note = (noteID: string, text = 'text of ' + noteID) => ({ vaultID: 'v1', noteID, text });
const found = (withheld: number, items: ReturnType<typeof note>[] = []) => ({ items, unchecked: false, withheld });
const panel = () => target.querySelector<HTMLElement>('[data-testid="signout-pending"]');
const buttons = () => [...panel()!.querySelectorAll<HTMLButtonElement>('.modal-actions button')];
async function press(b: HTMLElement): Promise<void> {
  b.click();
  await settle();
}
const ask = () => press([...target.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.includes('Sair de'))!);

let out: ReturnType<typeof vi.spyOn>;
let down: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('no network'); }));
  target = document.body.appendChild(document.createElement('div'));
  accounts.list = [ANA];
  accounts.ready = true;
  out = vi.spyOn(accounts, 'signOut').mockResolvedValue(undefined as never);
  down = vi.spyOn(offlineModule, 'downloadText').mockImplementation(() => {});
});
afterEach(async () => {
  if (cmp) void unmount(cmp);
  cmp = null;
  target.remove();
  accounts.list = [];
  books.clear();
  offline.rescues = [];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await setLocale('pt-BR');
});

describe('signing out in the books selector', () => {
  it('with text the server withholds: says how many, with the focus on Cancelar; Esc gives up', async () => {
    vi.spyOn(offline, 'unsentOf').mockResolvedValue(found(1));
    await show(VaultsView);
    await ask();
    expect(panel()!.querySelector('[data-testid="signout-withheld"]')?.textContent).toBe('1 nota que o servidor não mostra mais tem texto que não foi enviado. Ele não pode ser baixado e é apagado ao sair.');
    expect(buttons()).toHaveLength(2); // nothing to download
    expect(document.activeElement).toBe(buttons()[0]);
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await settle();
    expect([panel(), out.mock.calls]).toEqual([null, []]);
  });

  it('R3: a note withheld while the question is open is not downloaded, and it is asked again', async () => {
    const read = vi.spyOn(offline, 'unsentOf').mockResolvedValue(found(0, [note('a'), note('b')]));
    await show(VaultsView);
    await ask();
    read.mockResolvedValue(found(1, [note('a')]));
    await press(buttons()[2]);
    expect([down.mock.calls, out.mock.calls]).toEqual([[], []]);
    expect(panel()!.querySelector('[data-testid="signout-withheld"]')).toBeTruthy();
    expect(document.activeElement).toBe(buttons()[0]);
    await press(buttons()[2]);
    expect(down.mock.calls).toEqual([['a.local.md', 'text of a']]);
    expect(out).toHaveBeenCalledWith(ANA.key);
  });

  it('text typed while the question is open is not erased by "sem baixar" without asking', async () => {
    const read = vi.spyOn(offline, 'unsentOf').mockResolvedValue(found(0, [note('a')]));
    await show(VaultsView);
    await ask();
    read.mockResolvedValue(found(0, [note('a'), note('b')]));
    await press(buttons()[1]);
    expect(out).not.toHaveBeenCalled();
    await press(buttons()[1]);
    expect(out).toHaveBeenCalledTimes(1);
  });
});

describe('the keyboard in the books selector', () => {
  const book = (id: string) => ({ id, vault_id: id, name: 'Livro ' + id, server_url: S, account: 'ana' });
  const press1 = async (el: HTMLElement, key: string) => {
    // As a browser does: the key first, then the click when nobody took it.
    if (el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })) && el.matches('button')) el.click();
    await settle();
  };

  it('C-101: Enter and Space on a button press it, and open no book', async () => {
    books.list = [book('v1'), book('v2')] as never;
    const open = vi.spyOn(books, 'setActive').mockImplementation(() => {});
    vi.spyOn(offline, 'unsentOf').mockResolvedValue(found(0));
    await show(VaultsView);
    const add = [...target.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === 'Adicionar servidor')!;
    const people = target.querySelector<HTMLElement>('[data-testid="row-people"]')!;
    for (const key of ['Enter', ' ']) {
      uiState.accountModal = null;
      await press1(add, key);
      expect(uiState.accountModal, key).toBeTruthy();
      uiState.accountModal = null;
    }
    expect(open).not.toHaveBeenCalled();
    await press1(people, 'Enter');
    expect(books.pendingSettingsTab).toBe('people');
    expect(open.mock.calls).toEqual([['v1']]); // by "Pessoas", not by the row
    open.mockClear();
    await press1(target.querySelector<HTMLElement>('.vault-row[data-i="1"]')!, 'Enter');
    expect(open.mock.calls.flat()).toContain('v2'); // the row itself still opens
  });

  it('C-102: "Sair…" in the settings lands on the account\'s button; it asks, with the focus on Cancelar', async () => {
    vi.spyOn(offline, 'unsentOf').mockResolvedValue(found(0));
    uiState.signOutHere = true;
    await show(VaultsView);
    expect(document.activeElement?.textContent).toContain('Sair de');
    expect(uiState.signOutHere).toBe(false);
    await press(document.activeElement as HTMLElement);
    expect(panel()!.querySelector('h2')!.textContent).toMatch(/^Sair de .* neste navegador\?$/);
    expect(buttons().map((b) => b.textContent)).toEqual(['Cancelar', 'Sair']);
    expect(document.activeElement).toBe(buttons()[0]);
    expect(out).not.toHaveBeenCalled();
    await press(buttons()[0]);
    expect([panel(), out.mock.calls]).toEqual([null, []]);
    await ask();
    await press(buttons()[1]);
    expect(out).toHaveBeenCalledWith(ANA.key);
  });

  it('C-103: a book that could not be made leaves the focus on its name', async () => {
    vi.spyOn(vaults, 'create').mockRejectedValue(new Error('500'));
    await show(VaultCreateModal);
    const name = target.querySelector<HTMLInputElement>('input')!;
    name.value = 'Obras';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    target.querySelector<HTMLFormElement>('form')!.requestSubmit();
    (document.activeElement as HTMLElement).blur();
    await settle();
    expect(vaults.create).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(name);
    expect(name.value).toBe('Obras');
  });
});

describe('the server ended the session', () => {
  const scope = offline.scopeOfAccount(ANA);
  const wipe = async (...notes: string[]) => {
    vi.spyOn(offline.store, 'wipeScope').mockImplementation(async (_s, w) => (w?.withheld?.add('v1|x').add('v1|y'), notes.map((n) => note(n))));
    await offline.wipeAccount(ANA, 'session_ended');
  };
  const banner = () => target.querySelector('[data-testid="offline-rescue"]');

  it.each([
    ['pt-BR', '2 notas que o servidor não mostra mais tinham texto que não foi enviado: ele foi apagado.'],
    ['en', '2 notes the server no longer shows had text that was not sent: it was erased.'],
  ] as const)('withheld text is gone: one line says how many notes, and nothing else (%s)', async (lang, line) => {
    await setLocale(lang);
    await wipe();
    await show(OfflineRescueBanner);
    expect(banner()?.querySelector('[data-testid="rescue-withheld"]')?.textContent).toBe(line);
    expect(banner()!.querySelectorAll('button')).toHaveLength(1); // no download
    await press(banner()!.querySelector('button')!);
    expect(banner()).toBeNull();
  });

  it.each([
    ['pt-BR', 'Não deu para ler as cópias offline deste navegador: se havia nelas texto não enviado, ele se perdeu.'],
    ['en', 'This browser’s offline copies could not be read: any unsent text in them is lost.'],
  ] as const)('W6: erased without being read: one line, and OK (%s)', async (lang, line) => {
    await setLocale(lang);
    vi.spyOn(offline.store, 'wipeScope').mockImplementation(async (_s, w) => ((w!.unread = true), []));
    await offline.wipeAccount(ANA, 'session_ended');
    await show(OfflineRescueBanner);
    expect(banner()?.querySelector('[data-testid="rescue-unread"]')?.textContent).toBe(line);
    expect(banner()!.querySelectorAll('button')).toHaveLength(1);
    await press(banner()!.querySelector('button')!);
    expect(banner()).toBeNull();
  });

  it.each([
    ['pt-BR', 'Nem tudo foi apagado deste navegador. O lumi vai tentar de novo; num computador compartilhado, apague também os dados deste site no navegador.'],
    ['en', 'Not everything was erased from this browser. lumi will try again; on a shared computer, also clear this site’s data in the browser.'],
  ] as const)('F3: not everything was erased: one line, beside the others, and OK (%s)', async (lang, line) => {
    await setLocale(lang);
    offline.unerased = ['k'];
    await show(OfflineRescueBanner);
    const el = () => target.querySelector('[data-testid="wipe-unerased"]');
    expect(el()?.querySelector('span')?.textContent).toBe(line);
    await press(el()!.querySelector('button')!);
    expect([el(), offline.unerased]).toEqual([null, []]);
  });

  it('beside text that may be downloaded; it goes with the account', async () => {
    await wipe('a');
    await show(OfflineRescueBanner);
    expect(banner()!.textContent).toContain('1 nota tinha alterações');
    expect(banner()!.textContent).toContain('2 notas que o servidor não mostra mais');
    offline.dropRescues(scope);
    await settle();
    expect(banner()).toBeNull();
  });

  it('the store counts them', async () => {
    const { IDBFactory } = await import('fake-indexeddb');
    const { OfflineStore } = await import('../lib/offline-store.ts');
    const store = new OfflineStore(new IDBFactory());
    for (const noteID of ['a', 'b']) await store.saveReplica({ origin: S, userID: 'u-ana', vaultID: 'v1', noteID }, { localClients: [1], merge: () => ({ state: new Uint8Array(4), text: noteID, dirty: true }) });
    await store.markWithheld(scope, 'v1', ['b']);
    expect((await store.withheld(scope)).has(withheldKey(note('b')))).toBe(true);
    const withheld = new Set<string>();
    expect((await store.wipeScope(scope, { withheld })).map((i) => i.noteID)).toEqual(['a']);
    expect([...withheld]).toEqual(['v1|b']);
  });
});
