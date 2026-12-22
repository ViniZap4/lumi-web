// @vitest-environment jsdom
//
// The account switch (LUMI-363): lastBookOf / switchAccount, the switcher's
// keys and states, an expired session, an account without a book, sign-out
// with unsent text, and a session that never changes account.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import AccountChip from './AccountChip.svelte';
import AccountSwitcher from './AccountSwitcher.svelte';
import { accounts } from '../lib/accounts.svelte.ts';
import { accountCommands } from '../lib/account-commands.ts';
import { finishSwitch, goToAccount } from '../lib/account-switch.ts';
import { books } from '../lib/books.svelte.ts';
import type { Book } from '../lib/books-model.ts';
import { planSession } from '../lib/editor-boot.ts';
import { offline } from '../lib/offline.svelte.ts';
import * as offlineModule from '../lib/offline.svelte.ts';
import { toasts } from '../lib/toasts.svelte.ts';
import { uiState } from '../lib/uistate.svelte.ts';
// Loaded when a book goes: here before the test ends.
import '../lib/forget-book.ts';

const A = 'https://a.example';
const B = 'https://b.example';
const ANA = `${A}#ana`;
const EVA = `${A}#eva`;
const ANA_B = `${B}#ana`;

const meta = (server_url: string, username: string, user_id = 'u-' + username) => ({ server_url, username, user_id, display_name: username === 'ana' ? 'Ana Reis' : username, added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: false });
const book = (id: string, server_url: string, account: string, sort: number, last: string | null): Book => ({ id, name: id, kind: 'bound', server_url, account, vault_id: 'v-' + id, sort, added_at: '2026-01-01T00:00:00Z', last_opened_at: last });

let cmp: Record<string, unknown> | null = null;
let target: HTMLElement;
const settle = async () => {
  for (let i = 0; i < 6; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
};
async function open(): Promise<void> {
  uiState.accountSwitcher = true;
  cmp = mount(AccountSwitcher, { target });
  await settle();
}
function key(k: string): void {
  (document.activeElement ?? target).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  flushSync();
}
const sel = () => target.querySelector('.row.sel') as HTMLElement | null;
const row = (k: string) => target.querySelector(`[data-key="${k}"]`)!;

const P = Element.prototype as unknown as Record<string, unknown>;
P.animate ??= () => ({ cancel() {}, finish() {}, onfinish: null });

beforeEach(async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('no network'); }));
  for (const a of [...accounts.list]) await accounts.forget(a.key);
  books.clear();
  await accounts.add(meta(A, 'ana'), 'tok-ana');
  await accounts.add(meta(A, 'eva'), 'tok-eva');
  await accounts.add(meta(B, 'ana', 'u-ana-b'), 'tok-ana-b');
  books.list = [book('casa', A, 'ana', 10, '2026-12-01T00:00:00Z'), book('obra', A, 'ana', 20, '2026-12-05T00:00:00Z'), book('lab', A, 'eva', 30, null), book('atas', A, 'eva', 40, null)];
  books.setActive('casa');
  offline.dirty = {};
  uiState.accountModal = null;
  toasts.list = [];
  target = document.body.appendChild(document.createElement('div'));
});
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('books: lastBookOf and switchAccount', () => {
  it('opens the most recent book, else the first in the manual order', () => {
    books.list = [book('casa', A, 'ana', 10, '2026-12-01T00:00:00Z'), book('obra', A, 'ana', 20, '2026-12-05T00:00:00Z'), book('atas', A, 'eva', 40, null), book('lab', A, 'eva', 30, null)];
    expect(books.lastBookOf(ANA)?.id).toBe('obra');
    expect(books.lastBookOf(EVA)?.id).toBe('lab');
    expect(books.lastBookOf(ANA_B)).toBeNull();
    books.revoked = { obra: 'removed' };
    expect(books.lastBookOf(ANA)?.id).toBe('casa');
  });

  it('switches, remembers the account it left, and back again', () => {
    expect(books.switchAccount(EVA)).toBe(true);
    expect(books.active?.account).toBe('eva');
    expect(books.previousAccount).toBe(ANA);
    books.switchAccount(ANA);
    expect(books.active?.id).toBe('casa');
    expect(books.previousAccount).toBe(EVA);
    expect(books.switchAccount('nobody')).toBe(false);
  });

  it('an account with no book becomes the current one, on Início', () => {
    books.switchAccount(ANA_B);
    expect(books.homeOpen).toBe(true);
    expect(books.activeAccountKey()).toBe(ANA_B);
    expect(books.previousAccount).toBe(ANA);
    books.setActive('casa');
    expect(books.activeAccountKey()).toBe(ANA);
    books.switchAccount(ANA_B);
    books.closeHome(); // Esc: back to the open book and its account
    expect(books.activeAccountKey()).toBe(ANA);
  });
});

describe('the switcher', () => {
  it('groups by server; the cursor opens on the previous account; Enter goes there', async () => {
    books.switchAccount(EVA);
    await open();
    expect([...target.querySelectorAll('.srv')].map((e) => e.textContent)).toEqual(['a.example2 contas neste servidor', 'b.example']);
    expect(sel()?.dataset.key).toBe(ANA);
    expect(row(EVA).textContent).toContain('atual');
    expect(row(ANA).textContent).toContain('casa');
    expect(row(ANA_B).textContent).toContain('sem livro ainda');
    key('Enter');
    expect(uiState.accountSwitcher).toBe(false);
    expect(books.active?.account).toBe('ana');
  });

  it('j k G move while the filter is empty; typing filters; Esc clears, then closes', async () => {
    await open();
    key('G');
    expect(sel()?.dataset.key).toBe('manage');
    key('k');
    expect(sel()?.dataset.key).toBe('add');
    const input = target.querySelector('input')!;
    input.value = 'eva';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect([...target.querySelectorAll<HTMLElement>('.row')].map((r) => r.dataset.key)).toEqual([EVA, 'add', 'manage']);
    key('Escape');
    expect(uiState.accountSwitcher).toBe(true);
    expect(target.querySelectorAll('.row')).toHaveLength(5);
    key('Escape');
    expect(uiState.accountSwitcher).toBe(false);
  });

  it('"Adicionar conta" goes through the one add-server entry point', async () => {
    const add = vi.spyOn(uiState, 'openAddServer');
    await open();
    key('G');
    key('k');
    key('Enter');
    expect(add).toHaveBeenCalledOnce();
  });

  it('an expired session signs in first, then finishes the switch', async () => {
    accounts.markNeedsLogin(EVA, 'x');
    await open();
    expect(row(EVA).textContent).toContain('sessão expirada');
    row(EVA).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(uiState.accountModal).toEqual({ server: A, username: 'eva' });
    expect(uiState.afterSignIn).toBe(EVA);
    expect(books.active?.account).toBe('ana'); // not before the sign-in
    finishSwitch(EVA);
    expect(books.active?.account).toBe('ana');
    await accounts.add(meta(A, 'eva'), 'tok-eva-2');
    finishSwitch(EVA);
    expect(books.active?.account).toBe('eva');
    // giving up forgets the switch
    uiState.openSignIn(A, 'eva', EVA);
    uiState.closeAccountModal();
    expect(uiState.afterSignIn).toBeNull();
  });

  it('unsent edits: a word, never a number; the switch goes on and says they stay queued', async () => {
    offline.dirty = { [`${offline.scopeOfAccount(accounts.get(ANA)!)}|v-casa`]: ['n1', 'n2'] };
    await open();
    expect(row(ANA).textContent).toContain('edições a enviar');
    expect(row(EVA).textContent).not.toContain('edições a enviar');
    goToAccount(EVA);
    expect(books.active?.account).toBe('eva');
    expect(toasts.list.at(-1)?.text).toBe('Agora em @eva. As edições de @ana (a.example) seguem na fila.');
  });

  it('x asks first, on Cancelar; unsent text is downloaded before signing out', async () => {
    const down = vi.spyOn(offlineModule, 'downloadText').mockImplementation(() => {});
    vi.spyOn(offline, 'unsentOf').mockResolvedValue({ items: [{ vaultID: 'v-lab', noteID: 'n1', text: 'typed' }], unchecked: false, withheld: 0 });
    const out = vi.spyOn(accounts, 'signOut').mockImplementation(async (k) => { await accounts.forget(k); });
    await open();
    expect(sel()?.dataset.key).toBe(EVA);
    key('x');
    await settle();
    expect(target.querySelector('[data-testid="account-signout"]')?.textContent).toContain('1 nota tem texto que não chegou ao servidor');
    expect(document.activeElement?.hasAttribute('data-cancel')).toBe(true);
    key('Escape');
    await settle();
    expect(out).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(target.querySelector('input'));
    key('x');
    await settle();
    key('l');
    (document.activeElement as HTMLElement).click();
    await settle();
    expect(down).toHaveBeenCalledWith('n1.local.md', 'typed');
    expect(down.mock.invocationCallOrder[0]).toBeLessThan(out.mock.invocationCallOrder[0]);
    expect(accounts.get(EVA)).toBeNull();
    expect(uiState.accountSwitcher).toBe(true);
  });
});

describe('signing out with text the server withholds', () => {
  const found = (withheld: number, items: Array<{ vaultID: string; noteID: string; text: string }> = [], unchecked = false) => ({ items, unchecked, withheld });
  const typed = { vaultID: 'v-lab', noteID: 'n1', text: 'typed' };
  const warning = () => target.querySelector('[data-testid="signout-withheld"]')?.textContent;
  const out = () => vi.spyOn(accounts, 'signOut').mockImplementation(async (k) => { await accounts.forget(k); });

  it('says how many notes, and that their text is erased', async () => {
    vi.spyOn(offline, 'unsentOf').mockResolvedValue(found(2));
    const down = vi.spyOn(offlineModule, 'downloadText').mockImplementation(() => {});
    const left = out();
    await open();
    key('x');
    await settle();
    expect(warning()).toBe('2 notas que o servidor não mostra mais têm texto que não foi enviado. Ele não pode ser baixado e é apagado ao sair.');
    expect(document.activeElement?.hasAttribute('data-cancel')).toBe(true);
    key('l');
    (document.activeElement as HTMLElement).click();
    await settle();
    expect(left).toHaveBeenCalledWith(EVA);
    expect(down).not.toHaveBeenCalled();
  });

  it('asks again when more of it is withheld by the time of the click', async () => {
    const read = vi.spyOn(offline, 'unsentOf').mockResolvedValue(found(0, [typed]));
    const down = vi.spyOn(offlineModule, 'downloadText').mockImplementation(() => {});
    const left = out();
    await open();
    key('x');
    await settle();
    expect(warning()).toBeUndefined();
    read.mockResolvedValue(found(1));
    for (const n of [0, 1]) {
      key('l');
      (document.activeElement as HTMLElement).click();
      await settle();
      expect(left).toHaveBeenCalledTimes(n);
      if (n) break;
      expect(warning()).toContain('1 nota que o servidor não mostra mais');
      expect(document.activeElement?.hasAttribute('data-cancel')).toBe(true);
    }
    expect(down).not.toHaveBeenCalled();
  });

  it('storage that stopped answering: what the question listed is downloaded, less what is withheld since', async () => {
    const other = { vaultID: 'v-lab', noteID: 'n2', text: 'segredo' };
    const read = vi.spyOn(offline, 'unsentOf').mockResolvedValue(found(0, [typed, other]));
    vi.spyOn(offline, 'may').mockImplementation((_s, i) => i.noteID !== 'n2');
    const down = vi.spyOn(offlineModule, 'downloadText').mockImplementation(() => {});
    out();
    await open();
    key('x');
    await settle();
    read.mockResolvedValue(found(0, [], true));
    key('l');
    (document.activeElement as HTMLElement).click();
    await settle();
    expect(down.mock.calls).toEqual([['n1.local.md', 'typed']]);
  });
});

describe('around it', () => {
  it('the chip shows the current account and the unsent mark', async () => {
    cmp = mount(AccountChip, { target });
    flushSync();
    expect(target.querySelector('.who')?.textContent).toBe('@anaa.example');
    expect(target.querySelector('[data-testid="account-unsent"]')).toBeNull();
    offline.dirty = { [`${offline.scopeOfAccount(accounts.get(EVA)!)}|v-lab`]: ['n1'] };
    flushSync();
    expect(target.querySelector('[data-testid="account-unsent"]')).not.toBeNull();
    target.querySelector<HTMLElement>('button')!.click();
    expect(uiState.accountSwitcher).toBe(true);
  });

  it('the palette lists the other accounts, the server beside a repeated username', () => {
    expect(accountCommands().map((c) => c.title)).toEqual(['Trocar de conta…', 'Trocar para @eva', 'Trocar para @ana (b.example)']);
  });

  it('a pane of another account names it; one of the current account does not', () => {
    expect(books.otherAccountOf('v-lab')).toBe('@eva a.example');
    expect(books.otherAccountOf('v-obra')).toBe('');
  });
});

describe('a session keeps its account for life (never sent as somebody else)', () => {
  it('ticket and token stay with the account the note was opened as, after a switch of server', async () => {
    const p = await planSession('v-casa', 'n1');
    if (typeof p === 'string') throw new Error(p);
    const mine = vi.spyOn(accounts.client(ANA), 'createNoteWsTicket').mockResolvedValue({ ticket: 't' } as never);
    const theirs = vi.spyOn(accounts.client(ANA_B), 'createNoteWsTicket').mockResolvedValue({ ticket: 'x' } as never);
    books.switchServer('casa', { server_url: B, account: 'ana', federation_role: null });
    books.switchAccount(EVA);
    await p.options.fetchTicket!();
    expect(mine).toHaveBeenCalledOnce();
    expect(theirs).not.toHaveBeenCalled();
    expect(p.options.getToken!()).toBe('tok-ana');
  });

  it('no token once another user signs in under the same name', async () => {
    const p = await planSession('v-casa', 'n1');
    if (typeof p === 'string') throw new Error(p);
    await accounts.forget(ANA);
    expect(p.options.getToken!()).toBeNull();
    await accounts.add(meta(A, 'ana', 'u-somebody-else'), 'tok-other');
    expect(p.options.getToken!()).toBeNull();
  });
});
