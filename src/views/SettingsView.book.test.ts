// @vitest-environment jsdom
//
// The open book inside the settings screen (LUMI-362; SPEC-SETTINGS §2.1,
// SPEC-KEYMAP §4.7 "Inside a book's settings"): where `,` and `Space b`
// land, whose keys are whose, what Esc closes first, and that the view
// underneath is covered, never unmounted.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

const caps = { list: ['*'] };
vi.mock('../lib/api.ts', async (orig) => {
  const actual = await orig<typeof import('../lib/api.ts')>();
  const m = (id: string, name: string, role: string, capabilities: string[]) => ({ vault_id: 'v1', user_id: id, role_id: role, username: name, display_name: name, role_name: role, capabilities, joined_at: '2026-01-02T00:00:00Z' });
  return {
    ...actual,
    listVaultMembers: vi.fn(async () => [m('u1', 'ana', caps.list[0] === '*' ? 'Admin' : 'Editor', caps.list), m('u2', 'bia', 'Editor', []), m('u3', 'caio', 'Editor', [])]),
    listVaultRoles: vi.fn(async () => [{ id: 'Admin', vault_id: 'v1', name: 'Admin', capabilities: ['*'], is_seed: true }, { id: 'Editor', vault_id: 'v1', name: 'Editor', capabilities: [], is_seed: false }]),
    listVaultInvites: vi.fn(async () => []),
    listFederations: vi.fn(async () => []),
    listFederationInvites: vi.fn(async () => []),
    listFederatedMembers: vi.fn(async () => []),
    updateVaultRole: vi.fn(async () => ({})),
  };
});

import SettingsView from './SettingsView.svelte';
import { accounts } from '../lib/accounts.svelte.ts';
import { auth } from '../lib/auth.svelte.ts';
import { books } from '../lib/books.svelte.ts';
import { federation } from '../lib/federation.svelte.ts';
import { uiState } from '../lib/uistate.svelte.ts';
import { bookVisit } from '../lib/settings/visit.svelte.ts';
import { vaults } from '../lib/vaults.svelte.ts';
import { vaultMembers } from '../lib/vaultmembers.svelte.ts';

let shell: HTMLElement;
let target: HTMLElement;
let cmp: Record<string, unknown> | null = null;

async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}
async function until(fn: () => unknown, label: string): Promise<void> {
  const end = Date.now() + 5000;
  while (!fn()) {
    if (Date.now() > end) throw new Error('timed out: ' + label);
    await settle();
  }
}
const q = <T extends HTMLElement = HTMLElement>(sel: string) => target.querySelector<T>(sel);
const at = () => document.activeElement as HTMLElement;
/** The key as the browser sends it: to the focused element. */
async function key(k: string, init: KeyboardEventInit = {}): Promise<KeyboardEvent> {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  at().dispatchEvent(e);
  await settle();
  return e;
}
const openEntry = () => q('[data-entry="book:' + books.bookForVault('v1')!.id + '"]');
const page = () => q('[data-book-page]');
const tabOn = () => q('[role="tab"][aria-selected="true"]')?.id ?? null;
async function open(link: string): Promise<void> {
  uiState.settings = link;
  cmp = mount(SettingsView, { target });
  await until(() => !link.startsWith('book') || (vaultMembers.members.length && at().getAttribute('role') === 'tab'), 'the book page');
}

beforeEach(async () => {
  caps.list = ['*'];
  await accounts.add(
    { server_url: 'https://lumi.work.com', username: 'ana', user_id: 'u1', display_name: 'Ana', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: false },
    'tk',
  );
  auth.user = { id: 'u1', username: 'ana' } as never;
  books.addCreated({ id: 'v1', name: 'Cardápios', slug: 'cardapios', created_by: 'u1', created_at: '', owner_user_id: 'u9' }, 'https://lumi.work.com#ana');
  books.setActive('v1');
  // The shell the screen covers.
  shell = document.body.appendChild(document.createElement('div'));
  shell.innerHTML = '<div class="vault-home"><header class="topbar"><button id="bar">x</button></header><div id="stage"><div id="note" tabindex="-1"></div></div></div>';
  shell.querySelector<HTMLElement>('#note')!.focus();
  target = document.body.appendChild(document.createElement('div'));
});
afterEach(async () => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
  shell.remove();
  uiState.closeSettings();
  await vaultMembers.openVault(null);
  await federation.openVault(null);
  books.homeOpen = false;
  books.clear();
  for (const a of [...accounts.list]) await accounts.forget(a.key);
  vaults.clear();
});

describe('where it opens', () => {
  it('`,` with a book open lands on that book, on its tab; who I am is said', async () => {
    await open('landing');
    await until(() => page() && at().getAttribute('role') === 'tab', 'landing');
    expect(tabOn()).toBe('vs-tab-people');
    expect(openEntry()!.getAttribute('aria-current')).toBe('page');
    await until(() => page()!.textContent!.includes('Você é Admin'), 'the role');
    expect(page()!.textContent).toContain('Você é Admin como @ana em lumi.work.com.');
    expect(page()!.textContent).not.toContain('aqui você só vê');
  });

  it('on Início no book is open: the first section', async () => {
    books.homeOpen = true;
    await open('landing');
    await settle();
    expect(page()).toBeNull();
    expect(q('[data-section="general"]')!.getAttribute('aria-current')).toBe('page');
    expect(q('[data-testid="settings-back"]')!.textContent).toContain('Voltar ao Início');
  });

  it('a tab asked for wins; `Space b` alone goes back to the tab used last', async () => {
    await open('book:roles');
    expect(tabOn()).toBe('vs-tab-roles');
    await key('3');
    unmount(cmp!);
    uiState.closeSettings();
    await open('book');
    expect(tabOn()).toBe('vs-tab-sharing');
    await key('1');
  });

  it('`:settings livros` is still the section, and its book rows open the tab here', async () => {
    await open(':settings livros');
    await settle();
    expect(q('[data-section="books"]')!.getAttribute('aria-current')).toBe('page');
    q('[data-row="books.rules"]')!.click();
    await until(() => at().id === 'vs-tab-folders', 'the folders tab');
    expect(uiState.settings).not.toBeNull();
    await key('1');
  });

  it('a role that cannot change them sees text and one sentence', async () => {
    caps.list = ['note.read'];
    await open('book');
    expect(page()!.textContent).toContain('Você é Editor como @ana em lumi.work.com. Quem gerencia o livro muda estes ajustes; aqui você só vê.');
    expect(page()!.querySelector('[data-testid="person-row"] select')).toBeNull();
  });
});

describe('keys in the page', () => {
  it('digits, brackets and arrows change tab, once; past the last, nothing', async () => {
    await open('book');
    await key('2');
    expect(tabOn()).toBe('vs-tab-roles');
    expect(at().id).toBe('vs-tab-roles');
    await key(']');
    expect(tabOn()).toBe('vs-tab-sharing');
    await key('[');
    expect(tabOn()).toBe('vs-tab-roles');
    await key('ArrowLeft');
    expect(tabOn()).toBe('vs-tab-people');
    await key('[');
    expect(tabOn()).toBe('vs-tab-integrations'); // wraps
    await key(']');
    expect(tabOn()).toBe('vs-tab-people');
    caps.list = [];
    await vaultMembers.openVault(null);
    await vaultMembers.openVault('v1');
    await settle();
    await key('9');
    expect(tabOn()).toBe('vs-tab-projects');
    await key('1');
  });

  it('`3j` opens the third tab and moves one row; on the list it is a count', async () => {
    await open('book');
    await key('j');
    await key('j');
    expect(at().textContent).toContain('bia');
    await key('G');
    expect(at().textContent).toContain('caio');
    await key('g');
    await key('g');
    expect(at().textContent).toContain('ana');
    await key('3');
    await key('j');
    expect(tabOn()).toBe('vs-tab-sharing');
    await key('1');
    // `h`, from the tab strip too: the list, where digits count.
    await key('h');
    expect(at()).toBe(openEntry());
    await key('3');
    await key('k');
    expect(at()).toBe(q('[data-section="accounts"]'));
    expect(page()).toBeNull();
    await key('G');
    await key('l');
    await until(() => at().getAttribute('role') === 'tab', 'back in the page');
  });

  it('Tab moves the focus in a page and cycles the scope elsewhere', async () => {
    await open('book');
    expect((await key('Tab')).defaultPrevented).toBe(false);
    await key('h');
    expect((await key('Tab')).defaultPrevented).toBe(true);
  });

  it('Space and Enter press a button of the page; on a tab Space is the leader', async () => {
    await open('book');
    page()!.querySelector<HTMLElement>('li.row button')!.focus();
    expect((await key(' ')).defaultPrevented).toBe(false);
    expect((await key('Enter')).defaultPrevented).toBe(false);
    q('#vs-tab-people')!.focus();
    expect((await key(' ')).defaultPrevented).toBe(true);
  });

  it('a text field keeps digits and brackets', async () => {
    await open('book:sharing');
    const f = page()!.querySelector<HTMLInputElement>('[role="tabpanel"] input')!;
    f.focus();
    for (const k of ['2', '[', ']', 'j', 'h', ',']) expect((await key(k)).defaultPrevented).toBe(false);
    expect(tabOn()).toBe('vs-tab-sharing');
    await key('Escape');
    expect(at().getAttribute('role')).toBe('tab');
    expect(uiState.settings).not.toBeNull();
    await key('1');
  });
});

describe('one list: this device, the accounts, the books', () => {
  const list = () => [...target.querySelectorAll<HTMLElement>('.sections > *')].map((e) => (e.tagName === 'H2' ? '# ' + e.textContent : (e.dataset.section ?? e.dataset.entry)));
  const BIA = 'https://notas.example.org#bia';
  const id = (v: string) => books.bookForVault(v)!.id;
  beforeEach(async () => {
    await accounts.add(
      { server_url: 'https://notas.example.org', username: 'bia', user_id: 'u2', display_name: 'Bia', added_at: '2026-01-02T00:00:00Z', expires_at: null, remember: false },
      'tk2',
    );
    books.addCreated({ id: 'v2', name: 'Receitas', slug: 'receitas', created_by: 'u1', created_at: '', owner_user_id: 'u1' }, 'https://lumi.work.com#ana');
    books.addCreated({ id: 'v3', name: 'Viagem', slug: 'viagem', created_by: 'u2', created_at: '', owner_user_id: 'u2' }, BIA);
    books.setActive(id('v1'));
  });

  it('three groups in order; sections first, the open book first; what is current and open is marked', async () => {
    await open('landing');
    expect(list()).toEqual([
      '# Este aparelho', 'general', 'appearance', 'editor', 'keyboard', 'ai', 'sync', 'privacy', 'about',
      '# Contas', 'accounts', 'acct:https://lumi.work.com#ana', 'acct:' + BIA,
      '# Livros', 'books', 'book:' + id('v1'), 'book:' + id('v2'), 'book:' + id('v3'),
    ]);
    expect(q('[data-entry="acct:https://lumi.work.com#ana"]')!.textContent).toMatch(/@ana.*atual/s);
    expect(openEntry()!.textContent).toMatch(/Cardápios.*aberto/s);
    expect(q(`[data-entry="book:${id('v3')}"]`)!.textContent).toContain('@bia em notas.example.org');
  });

  it('walking past a book does not open it; `l` does, and Esc goes back to the one before', async () => {
    const was = books.previousAccount;
    await open('landing');
    await key('h');
    await key('j');
    expect(at().dataset.entry).toBe('book:' + id('v2'));
    expect(books.activeID).toBe(id('v1'));
    await until(() => q('[data-testid="settings-entry"]'), 'the page of the book'); // lazy
    expect(q('[data-testid="settings-entry"]')!.textContent).toContain('Livro de @ana em lumi.work.com.');
    await key('j');
    await key('l');
    expect(books.activeID).toBe(id('v3'));
    await until(() => at().getAttribute('role') === 'tab', 'the other book');
    expect(q('#vs-title')!.textContent).toBe('Viagem');
    // Where one came from still reads as open, current, and the way back.
    expect(q('[data-testid="settings-back"]')!.textContent).toContain('Voltar para Cardápios');
    expect(openEntry()!.textContent).toContain('aberto');
    expect(q('[data-entry="acct:https://lumi.work.com#ana"]')!.textContent).toContain('atual');
    await key('Escape');
    expect(uiState.settings).toBeNull();
    expect(books.activeID).toBe(id('v1'));
    expect(books.previousAccount).toBe(was);
  });

  it('Space b in a pane with another book opens that book (`book@vault`)', async () => {
    uiState.openBookSettings(undefined, 'v2');
    expect(uiState.settings).toBe('book@v2');
    await open(uiState.settings!);
    expect(books.activeID).toBe(id('v2'));
    expect(q('#vs-title')!.textContent).toBe('Receitas');
    await key('Escape');
    expect(books.activeID).toBe(id('v1'));
    uiState.openBookSettings('ai', 'v1');
    expect(uiState.settings).toBe('book:ai');
  });

  it('from Início a book opens for its settings and Esc returns to Início', async () => {
    books.openHome();
    await open('landing');
    await settle();
    q(`[data-entry="book:${id('v2')}"]`)!.click();
    await until(() => at().getAttribute('role') === 'tab', 'the book');
    expect(q('[data-testid="settings-back"]')!.textContent).toContain('Voltar ao Início');
    await key('Escape');
    expect(books.homeOpen).toBe(true);
    expect(books.activeID).toBe(id('v1'));
  });

  it('using the top bar stays in the book on screen', async () => {
    await open('book@v2');
    shell.querySelector<HTMLElement>('#bar')!.click();
    await settle();
    expect(uiState.settings).toBeNull();
    expect(books.activeID).toBe(id('v2'));
    expect(bookVisit.origin).toBeNull();
  });

  it('an account page: its actions and books by keyboard; an expired one offers the sign-in, its book too', async () => {
    await open('landing');
    q(`[data-entry="acct:${BIA}"]`)!.click();
    await until(() => at().dataset.go, 'the page of the account'); // lazy
    expect(at().dataset.go).toBe('switch');
    await key('G');
    expect(at().textContent).toContain('Viagem');
    accounts.markNeedsLogin(BIA);
    await settle();
    expect(q(`[data-entry="acct:${BIA}"]`)!.textContent).toContain('expirada');
    await key('g');
    await key('g');
    expect(at().dataset.go).toBe('signin');
    await key('l');
    expect(uiState.accountModal).toEqual({ server: 'https://notas.example.org', username: 'bia' });
    uiState.closeAccountModal();
    q(`[data-entry="book:${id('v3')}"]`)!.click();
    await until(() => q('[data-testid="settings-entry"] h2')!.textContent === 'Viagem' && at().dataset.go, 'the page of the book');
    expect(books.activeID).toBe(id('v1')); // nothing opens without a session
    expect(at().dataset.go).toBe('signin');
    expect(q('[data-testid="settings-entry"]')!.textContent).toContain('A sessão desta conta expirou.');
  });

  it('what shows up under the screen later is covered too', async () => {
    await open('book');
    const el = document.createElement('div');
    shell.querySelector('.vault-home')!.append(el);
    await settle();
    expect(el.inert).toBe(true);
    unmount(cmp!);
    cmp = null;
    expect(el.inert).toBe(false);
  });
});

describe('Esc', () => {
  it('closes a confirm before the screen, with the focus on the way out', async () => {
    await open('book:roles');
    const del = [...page()!.querySelectorAll('button')].find((b) => b.textContent!.includes('Excluir') || b.textContent!.includes('Apagar'))!;
    del.focus();
    del.click();
    await settle();
    expect(q('[role="alertdialog"]')).not.toBeNull();
    expect(at().textContent).toContain('Cancelar');
    expect((await key('2')).defaultPrevented).toBe(false);
    expect(tabOn()).toBe('vs-tab-roles');
    await key('Escape');
    expect(q('[role="alertdialog"]')).toBeNull();
    expect(at()).toBe(del);
    expect(uiState.settings).not.toBeNull();
    await key('1');
    await key('Escape');
    expect(uiState.settings).toBeNull();
  });

  it('clears the search first, then leaves; the page and its state stay under the results', async () => {
    await open('book:people');
    const before = page();
    await key('/');
    const input = at() as HTMLInputElement;
    input.value = 'legenda';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    expect(q('[data-row="keyboard.legend"]')).not.toBeNull();
    expect(q('.book-host')!.hidden).toBe(true);
    await key('Escape');
    expect(page()).toBe(before);
    expect(q('.book-host')!.hidden).toBe(false);
    expect(at().getAttribute('role')).toBe('tab');
    await key('Escape');
    expect(uiState.settings).toBeNull();
  });
});

describe('a narrow screen shows the list or the page', () => {
  const view = () => q('[data-testid="settings-view"]')!.classList;
  it('`/` brings the box back, results stay on, Esc returns to the page', async () => {
    await open('book:people');
    expect(view().contains('at-list')).toBe(false);
    await key('/');
    expect(view().contains('at-list')).toBe(true);
    expect(at()).toBe(q('[data-testid="settings-search"]'));
    const input = at() as HTMLInputElement;
    input.value = 'legenda';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    expect(view().contains('finding')).toBe(true);
    await key('Escape');
    expect(view().contains('finding')).toBe(false);
    expect(view().contains('at-list')).toBe(false);
    expect(at().getAttribute('role')).toBe('tab');
  });
});

describe('the view underneath', () => {
  it('stays mounted and inert below a usable top bar; leaving gives the focus back', async () => {
    const note = shell.querySelector<HTMLElement>('#note')!;
    await open('book');
    expect(shell.querySelector<HTMLElement>('#stage')!.inert).toBe(true);
    expect(shell.querySelector<HTMLElement>('.topbar')!.inert).toBeFalsy();
    expect(q('[data-testid="settings-back"]')!.textContent).toContain('Voltar para Cardápios');
    unmount(cmp!);
    cmp = null;
    expect(shell.querySelector<HTMLElement>('#stage')!.inert).toBe(false);
    expect(document.activeElement).toBe(note);
  });

  it('using the top bar leaves the screen: what it opens belongs to the view', async () => {
    await open('book');
    shell.querySelector<HTMLElement>('#bar')!.click();
    expect(uiState.settings).toBeNull();
  });
});
