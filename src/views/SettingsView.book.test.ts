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

import { ApiError } from '../lib/types.ts';
import { FakeAIApi } from '../test/fake-ai-api.ts';
import SettingsView from './SettingsView.svelte';
import { accounts } from '../lib/accounts.svelte.ts';
import { auth } from '../lib/auth.svelte.ts';
import { books } from '../lib/books.svelte.ts';
import { federation } from '../lib/federation.svelte.ts';
import { uiState } from '../lib/uistate.svelte.ts';
import { appNav } from '../lib/nav/app-nav.svelte.ts';
import { NavHistory } from '../lib/nav/history.ts';
import { NavController } from './vault/nav.svelte.ts';
import { bookVisit } from '../lib/settings/visit.svelte.ts';
import { vaults } from '../lib/vaults.svelte.ts';
import { vaultMembers } from '../lib/vaultmembers.svelte.ts';
// Loaded when a book goes: here before the test ends.
import '../lib/forget-book.ts';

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
/** An edit not saved in the open tab, Tarefas. */
function editStatus(): void {
  const name = [...page()!.querySelectorAll<HTMLInputElement>('input')].find((i) => i.value === 'Feito')!;
  name.value = 'Pronto';
  name.dispatchEvent(new Event('input', { bubbles: true }));
  name.dispatchEvent(new Event('change', { bubbles: true }));
}
/** The pane history of the book shell underneath: a note of `from`, the
 *  book one came from, then one of the open book. */
function paneNav(from: string) {
  const openIn = vi.fn((_note: string, _where: string, _leaf: string, o: { vault: string }) => books.setActive(o.vault));
  const nav = new NavController({
    writeAddress: () => {},
    panes: { primaryLeaf: 'L1', activeLeafId: 'L1', state: null, leafList: [], info: {}, refs: {}, setLeafApp: vi.fn() },
    edit: { mode: false }, pane: 'note', soloApp: null, soloTab: null,
    noteHistory: { back: [], fwd: [], current: null },
    readerEl: () => null, cmd: { overlayOpen: () => false }, openIn,
  } as never);
  const h = new NavHistory();
  for (const [vault, note] of [[from, 'a'], ['v1', 'b']]) h.push({ key: `${vault}/${note}`, title: note!, data: { vault, note, tab: null, app: null } } as never);
  (nav as unknown as { hist: Map<string, unknown> }).hist.set('L1', h);
  nav.install();
  return { nav, openIn };
}
async function open(link: string): Promise<void> {
  if (cmp) unmount(cmp); // closed before, opened again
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

  it('Tab moves the focus, in a page and in the list: there is one scope', async () => {
    await open('book');
    expect((await key('Tab')).defaultPrevented).toBe(false);
    await key('h');
    expect((await key('Tab')).defaultPrevented).toBe(false);
  });

  it('a form opened from its button has the keyboard; Esc closes it, back to the button', async () => {
    await open('book:roles');
    const btn = page()!.querySelector<HTMLElement>('.invite-bar button')!;
    btn.focus();
    btn.click();
    await settle();
    expect(at().closest('form')).not.toBeNull();
    await key('Escape');
    expect(page()!.querySelector('form.create-form')).toBeNull();
    expect(at()).toBe(btn);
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

  async function type(text: string): Promise<void> {
    await key('/');
    const input = at() as HTMLInputElement;
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await until(() => q('[data-places], .empty, .srow[data-row]'), 'the search');
    await until(() => q('[data-places], .empty') || !/^(tarefas|receitas|integ|@)/.test(text), 'the places'); // lazy
  }
  const found = () => [...target.querySelectorAll<HTMLElement>('[data-place]')].map((e) => e.dataset.place);

  it('the search finds accounts, books and their tabs after the settings, says where each leads, and Enter opens exactly there', async () => {
    await open('book');
    await type('tarefas');
    expect(found()).toEqual(['v1', 'v2', 'v3'].map((v) => `book:${id(v)}/tasks`));
    expect(q(`[data-place="book:${id('v2')}/tasks"]`)!.textContent).toContain('Aba do livro Receitas, de @ana em lumi.work.com');
    const settings = target.querySelectorAll('.srow[data-row]');
    if (settings.length) expect(settings[settings.length - 1]!.compareDocumentPosition(q('[data-place]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await key('Enter');
    await key('G');
    await key('k');
    expect(q('.srow.cursor')!.dataset.place).toBe(`book:${id('v2')}/tasks`);
    expect(q('[data-testid="settings-legend"]')!.textContent).toContain('Enter abrir');
    expect(books.activeID).toBe(id('v1'));
    await key('Enter');
    await until(() => tabOn() === 'vs-tab-tasks' && at().getAttribute('role') === 'tab', 'the tab');
    expect(books.activeID).toBe(id('v2'));
    await key('1');
    await key('Escape');
    expect(uiState.settings).toBeNull();
    expect(books.activeID).toBe(id('v1'));
  });

  it('searching opens no book and asks no server, whatever is typed', async () => {
    await open('book');
    const net = vi.spyOn(globalThis, 'fetch');
    const activate = vi.spyOn(books, 'setActive');
    const api = await import('../lib/api.ts');
    const asked = vi.mocked(api.listVaultMembers).mock.calls.length;
    for (const s of ['conta', 'token', 'tema', 'conflito', 'r', 're', 'rec', 'rece', 'receitas']) await type(s);
    expect(found()).toEqual(['book:' + id('v2')]);
    await key('Enter');
    await key('j');
    expect(activate).not.toHaveBeenCalled();
    expect(net.mock.calls.map((c) => String(c[0]))).toEqual([]);
    expect(vi.mocked(api.listVaultMembers).mock.calls.length).toBe(asked);
    await key('Escape');
    expect(uiState.settings).not.toBeNull();
    expect(found()).toEqual([]);
    expect(at().getAttribute('role')).toBe('tab');
    net.mockRestore();
    activate.mockRestore();
  });

  it('the books of an account without a session are not found; the account is, and leads to its sign-in', async () => {
    await open('book');
    accounts.markNeedsLogin(BIA);
    await type('viagem');
    expect(found()).toEqual([]);
    expect(q('.empty')).not.toBeNull();
    await key('Escape');
    await type('receitas calendario');
    expect(q('[data-place] mark')!.textContent).toBe('Calendário');
    await key('Escape');
    await type('calendario');
    expect(found()).toEqual(['v1', 'v2'].map((v) => `book:${id(v)}/calendar`));
    await key('Escape');
    await type('@bia');
    expect(found()).toEqual(['acct:' + BIA]);
    expect(q('[data-place]')!.textContent).toContain('Entrar de novo');
    await key('Enter');
    await key('Enter');
    await until(() => at().dataset.go === 'signin', 'the sign-in row');
    expect(q('[data-entry="acct:' + BIA + '"]')!.getAttribute('aria-current')).toBe('page');
  });

  it('Integrações is found only where it shows', async () => {
    await open('book');
    await type('integracoes');
    expect(found()).toEqual([`book:${id('v1')}/integrations`]);
    await key('Escape');
    vaultMembers.members = vaultMembers.members.map((m) => ({ ...m, capabilities: ['note.read'], }));
    await type('integracoes');
    expect(found()).toEqual([]);
  });

  it('a result that leaves the book asks first about edits not saved', async () => {
    const api = new FakeAIApi().on('GET /api/vaults/v1/settings', { status: 200, body: { task_statuses: null } });
    const client = vi.spyOn(books, 'clientForVault').mockReturnValue(api.client);
    await open('book:tasks');
    await until(() => page()!.querySelector('[role="tabpanel"] input'), 'the tab');
    const name = [...page()!.querySelectorAll<HTMLInputElement>('input')].find((i) => i.value === 'Feito')!;
    name.value = 'Pronto';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    name.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    q('#vs-tab-tasks')!.focus();
    for (const [text, answer] of [['@bia', 'n'], ['consentimento', 'n'], ['receitas', 'n'], ['consentimento', 'y']] as const) {
      await type(text);
      await until(() => q('[data-place]'), 'the result');
      await key('Enter');
      await key('G');
      await key('Enter');
      expect(q('[data-testid="settings-drop"]'), text).not.toBeNull();
      expect(books.activeID).toBe(id('v1'));
      await key(answer);
      expect(q('[data-testid="settings-drop"]')).toBeNull();
      if (answer === 'n') await key('Escape'); // the results
      expect([...(page()?.querySelectorAll('input') ?? [])].some((i) => i.value === 'Pronto')).toBe(answer === 'n');
    }
    expect(q('[data-section="ai"]')!.getAttribute('aria-current')).toBe('page');
    client.mockRestore();
  });

  it('clicking a result leaves the cursor on it: after "n", Enter asks for the same one', async () => {
    const api = new FakeAIApi().on('GET /api/vaults/v1/settings', { status: 200, body: { task_statuses: null } });
    const client = vi.spyOn(books, 'clientForVault').mockReturnValue(api.client);
    await open('book:tasks');
    await until(() => page()!.querySelector('[role="tabpanel"] input'), 'the tab');
    editStatus();
    await settle();
    await type('tarefas');
    await until(() => found().length === 3, 'the results');
    const third = q(`[data-place="book:${id('v3')}/tasks"]`)!;
    third.focus();
    third.click();
    await settle();
    expect(q('[data-testid="settings-drop"]')).not.toBeNull();
    await key('n');
    expect(q('.srow.cursor')).toBe(third);
    // The browser presses the focused result (jsdom does not).
    expect((await key('Enter')).defaultPrevented).toBe(false);
    at().click();
    await settle();
    await key('y');
    await until(() => tabOn() === 'vs-tab-tasks', 'the tab');
    expect(books.activeID).toBe(id('v3'));
    client.mockRestore();
  });

  it('`h` on the results clears them and goes to the list', async () => {
    await open('book');
    await type('receitas');
    await key('Enter');
    await key('h');
    expect(found()).toEqual([]);
    expect(at()).toBe(openEntry());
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

// The review of LUMI-362: nothing of one book under another.
describe('moving from a book to another', () => {
  let v2: string;
  beforeEach(() => {
    books.addCreated({ id: 'v2', name: 'Receitas', slug: 'receitas', created_by: 'u1', created_at: '', owner_user_id: 'u1' }, 'https://lumi.work.com#ana');
    v2 = books.bookForVault('v2')!.id;
    books.setActive(books.bookForVault('v1')!.id);
    localStorage.clear();
    books.setActive(books.bookForVault('v1')!.id);
  });
  let client: { mockRestore(): void } | null = null;
  afterEach(() => (client?.mockRestore(), (client = null)));
  const rows = () => target.querySelectorAll('[data-testid="person-row"]');
  const go = async (): Promise<void> => {
    q(`[data-entry="book:${v2}"]`)!.click();
    await until(() => q('#vs-title')?.textContent === 'Receitas', 'the other book');
  };

  it.each([
    ['is slow', () => new Promise<never>(() => {})],
    ['answers 403', () => Promise.reject(new ApiError(403, { error: 'forbidden' }))],
    ['is offline', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('while the other book %s, no one of the first shows, nor can be removed', async (_, answer) => {
    const api = await import('../lib/api.ts');
    await open('book:people');
    await until(() => rows().length === 3, 'the people');
    expect(page()!.querySelector('button.danger')).not.toBeNull();
    vi.mocked(api.listVaultMembers).mockImplementationOnce(answer);
    await go();
    await settle();
    expect(rows()).toHaveLength(0);
    expect(page()!.textContent).not.toContain('bia');
    expect(page()!.querySelector('[role="tabpanel"] :is(button, select, input)')).toBeNull();
    expect(q('#vs-tab-people')!.textContent).toBe('Pessoas');
    for (const n of ['2', '3', '4']) {
      await key(n);
      expect(page()!.querySelector('[role="tabpanel"] :is(button, select, input)')).toBeNull();
    }
    await key('1');
  });

  it('something else moving the shared store does not show under this book', async () => {
    await open('book:people');
    await until(() => rows().length === 3, 'the people');
    const api = await import('../lib/api.ts');
    vi.mocked(api.listVaultMembers).mockClear();
    void vaultMembers.openVault('v2');
    await settle();
    expect(vaultMembers.vaultID).toBe('v1');
    expect(vi.mocked(api.listVaultMembers).mock.lastCall).toEqual(['v1']);
  });

  it('the invite form leaves a role of the first book, for none', async () => {
    const api = await import('../lib/api.ts');
    await open('book:people');
    await until(() => rows().length === 3, 'the people');
    vi.mocked(api.listVaultRoles).mockResolvedValueOnce([{ id: 'R2', vault_id: 'v2', name: 'Admin', capabilities: ['*'], is_seed: true }] as never);
    await go();
    await until(() => rows().length === 3, 'its people');
    [...page()!.querySelectorAll('button')].find((b) => b.textContent!.includes('Novo convite'))!.click();
    await settle();
    expect(page()!.querySelector<HTMLSelectElement>('form.create-form select')!.value).toBe('');
  });

  it('looking at a book does not make it the last one opened, nor the one a reload opens', async () => {
    const when = books.active!.last_opened_at;
    const reopens = () => localStorage.getItem('lumi.activeBook');
    const was = reopens();
    await open('book');
    await go();
    expect(books.activeID).toBe(v2);
    expect(books.list.find((b) => b.id === v2)!.last_opened_at).toBeNull();
    expect(reopens()).toBe(was);
    await key('Escape');
    expect(books.active!.last_opened_at).toBe(when);
    expect(reopens()).toBe(was);
    // Staying in it opens it.
    await open('book@v2');
    shell.querySelector<HTMLElement>('#bar')!.click();
    await settle();
    expect(books.active!.id).toBe(v2);
    expect(books.active!.last_opened_at).not.toBeNull();
    expect(reopens()).toBe(v2);
  });

  it('the book one came from is gone: Esc goes to Início', async () => {
    const B = 'https://notas.example.org#bia';
    await accounts.add({ server_url: 'https://notas.example.org', username: 'bia', user_id: 'u2', display_name: 'Bia', added_at: '2026-01-02T00:00:00Z', expires_at: null, remember: false }, 'tk2');
    books.addCreated({ id: 'v3', name: 'Viagem', slug: 'viagem', created_by: 'u2', created_at: '', owner_user_id: 'u2' }, B);
    books.setActive(books.bookForVault('v3')!.id);
    await open('book@v2');
    await accounts.forget(B);
    books.removeAccount(B);
    await settle();
    await key('Escape');
    expect(books.homeOpen).toBe(true);
    expect(books.previousAccount).not.toBe(B);
    expect(books.bookless).toBeNull();
  });

  it('a real account switch forgets the way back', async () => {
    await open('book@v2');
    expect(bookVisit.origin).not.toBeNull();
    const { goToAccount } = await import('../lib/account-switch.ts');
    goToAccount('https://lumi.work.com#ana');
    await settle();
    expect(bookVisit.origin).toBeNull();
  });

  it.each(['tasks', 'folders', 'calendar'])('%s: nothing is asked when nothing was edited, with an answer without values or none', async (tab) => {
    for (const status of [200, 403]) {
      const api = new FakeAIApi().on('GET /api/vaults/v1/settings', { status, body: status === 200 ? {} : { error: 'forbidden' } });
      client = vi.spyOn(books, 'clientForVault').mockReturnValue(api.client);
      await open('book:' + tab);
      await until(() => page()!.querySelector('[role="tabpanel"]') && api.calls('GET /api/vaults/v1/settings').length, 'the tab');
      await settle();
      await key('Escape');
      expect(q('[data-testid="settings-drop"]')).toBeNull();
      expect(uiState.settings).toBeNull();
      client.mockRestore();
    }
  });

  it('edits not saved are asked about before another book, Esc or the top bar takes them', async () => {
    const api = new FakeAIApi().on('GET /api/vaults/v1/settings', { status: 200, body: { task_statuses: null } });
    client = vi.spyOn(books, 'clientForVault').mockReturnValue(api.client);
    await open('book:tasks');
    await until(() => page()!.querySelector('[data-testid], input'), 'the tab');
    const name = [...page()!.querySelectorAll<HTMLInputElement>('input')].find((i) => i.value === 'Feito')!;
    name.value = 'Pronto';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    name.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    const ask = () => q('[data-testid="settings-drop"]');
    q(`[data-entry="book:${v2}"]`)!.click();
    await settle();
    expect(ask()!.textContent).toContain('Descartar as edições');
    expect(at().textContent).toBe('Cancelar'); // the way out has the focus
    await key('Escape');
    expect(ask()).toBeNull();
    expect(books.activeID).not.toBe(v2);
    expect([...page()!.querySelectorAll('input')].some((i) => i.value === 'Pronto')).toBe(true);
    shell.querySelector<HTMLElement>('#bar')!.click();
    await settle();
    expect(ask()).not.toBeNull();
    expect(uiState.settings).not.toBeNull();
    await key('n');
    // Walking the list away from it asks too.
    q('#vs-tab-tasks')!.focus();
    await key('h');
    await key('j');
    expect(ask()).not.toBeNull();
    await key('n');
    await key('Escape');
    expect(ask()).not.toBeNull();
    await key('y');
    expect(uiState.settings).toBeNull();
  });
});

describe('leaving a tab with edits not saved', () => {
  let client: { mockRestore(): void };
  const ask = () => q('[data-testid="settings-drop"]');
  const edited = () => [...(page()?.querySelectorAll('input') ?? [])].some((i) => i.value === 'Pronto');
  beforeEach(async () => {
    const api = new FakeAIApi().on('GET /api/vaults/v1/settings', { status: 200, body: { task_statuses: null } });
    client = vi.spyOn(books, 'clientForVault').mockReturnValue(api.client);
    await open('book:tasks');
    await until(() => page()!.querySelector('[role="tabpanel"] input'), 'the tab');
    editStatus();
    await settle();
    q('#vs-tab-tasks')!.focus();
  });
  afterEach(() => client.mockRestore());
  async function search(text: string): Promise<void> {
    await key('/');
    const input = at() as HTMLInputElement;
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
  }

  const click = async (sel: string) => {
    q(sel)!.focus();
    q(sel)!.click();
    await settle();
  };
  it.each<[string, () => Promise<unknown>, string]>([
    ['a digit', () => key('1'), 'people'],
    ['[', () => key('['), 'folders'],
    [']', () => key(']'), 'projects'],
    ['an arrow', () => key('ArrowRight'), 'projects'],
    ['a click', () => click('#vs-tab-roles'), 'roles'],
    ['a search result', async () => {
      await search('papeis cardapios');
      await until(() => q('[data-place$="/roles"]'), 'the result');
      await click('[data-place$="/roles"]');
    }, 'roles'],
    ['a link', async () => {
      uiState.openBookSettings('roles');
      await settle();
    }, 'roles'],
  ])('%s asks; "n" keeps the edit and the tab, "y" goes there', async (_, go, to) => {
    await go();
    expect(ask()!.textContent).toContain('Descartar as edições');
    expect(at().textContent).toBe('Cancelar');
    await key('n');
    expect(ask()).toBeNull();
    if (q<HTMLInputElement>('[data-testid="settings-search"]')!.value) await key('Escape');
    expect(tabOn()).toBe('vs-tab-tasks');
    expect(at().id).toBe('vs-tab-tasks');
    expect(edited()).toBe(true);
    if (_ === 'a link') uiState.settings = 'general', await settle(), await key('n');
    await go();
    await key('y');
    await until(() => tabOn() === 'vs-tab-' + to, 'the tab');
    expect(at().id).toBe('vs-tab-' + to);
    await key('1');
    expect(ask()).toBeNull(); // nothing left to ask about
  });

  it('the tab it is on asks nothing', async () => {
    await key('8');
    await click('#vs-tab-tasks');
    expect(ask()).toBeNull();
    expect(edited()).toBe(true);
    await key('1');
    await key('y');
  });

  it('a link to a section asks too', async () => {
    uiState.openSettings('accounts');
    await settle();
    expect(ask()).not.toBeNull();
    expect(edited()).toBe(true);
    await key('y');
    await until(() => q('[data-section="accounts"]')!.getAttribute('aria-current') === 'page', 'the section');
  });

  it('"Sair da conta…" waits for the answer: the overview opens only on "y"', async () => {
    const picker = vi.spyOn(books, 'openPicker');
    const run = async () => {
      await search('sair');
      q('[data-row="accounts.sign-out"] button')!.click();
      await settle();
    };
    await run();
    expect(ask()).not.toBeNull();
    expect(picker).not.toHaveBeenCalled();
    await key('n');
    expect(picker).not.toHaveBeenCalled();
    expect(uiState.settings).not.toBeNull();
    await run();
    await key('y');
    expect(picker).toHaveBeenCalledOnce();
    expect(uiState.settings).toBeNull();
    picker.mockRestore();
    books.pickerOpen = false;
  });

  it('back in the history, by key and by mouse, asks too', async () => {
    const nav = appNav();
    nav.drop();
    nav.hist.push({ key: 'home', title: 'Início', data: { kind: 'home' } });
    nav.hist.push({ key: 'settings', title: 'Configurações', data: { kind: 'settings', ref: 'book:tasks' } });
    nav.install();
    try {
      const mouse = () => (window.dispatchEvent(new MouseEvent('mouseup', { button: 3, cancelable: true })), settle());
      for (const back of [() => key('o', { ctrlKey: true }), mouse]) {
        q('#vs-tab-tasks')!.focus();
        await back();
        expect(ask()).not.toBeNull();
        expect(uiState.settings).not.toBeNull();
        expect(books.homeOpen).toBe(false);
        await key('n');
        expect(edited()).toBe(true);
        expect(nav.hist.current?.key).toBe('settings');
      }
      await mouse();
      await key('y');
      expect(uiState.settings).toBeNull();
      expect(books.homeOpen).toBe(true);
    } finally {
      nav.destroy();
      nav.drop();
    }
  });

  it("the browser's Back and Forward ask too, and never move the pane underneath", async () => {
    books.addCreated({ id: 'v0', name: 'Receitas', slug: 'receitas', created_by: 'u1', created_at: '', owner_user_id: 'u1' }, 'https://lumi.work.com#ana');
    const app = appNav();
    app.drop();
    for (const kind of ['home', 'settings', 'books'] as const) app.hist.push({ key: kind, title: kind, data: { kind, ref: 'book:tasks' } });
    app.hist.index = 1;
    const { nav, openIn } = paneNav('v0');
    const go = vi.spyOn(history, 'go').mockImplementation(() => {});
    const active = books.activeID;
    try {
      for (const [lumiNav, bounce] of [[0, 1], [2, -1]]) {
        q('#vs-tab-tasks')!.focus();
        window.dispatchEvent(new PopStateEvent('popstate', { state: { lumiNav } }));
        await settle();
        expect(openIn).not.toHaveBeenCalled();
        expect(books.activeID).toBe(active);
        expect(ask()).not.toBeNull();
        expect(go).toHaveBeenLastCalledWith(bounce);
        await key('n');
        expect(ask()).toBeNull();
        expect(edited()).toBe(true);
        expect(app.hist.current?.key).toBe('settings');
      }
    } finally {
      nav.destroy();
      app.drop();
      go.mockRestore();
    }
  });
});

it('one press of the mouse back button leaves the settings and moves no pane', async () => {
  await open('book:people');
  const app = appNav();
  app.drop();
  const id = books.activeID!;
  for (const e of [{ key: 'home', title: '', data: { kind: 'home' } }, { key: 'book:' + id, title: '', data: { kind: 'book', ref: id } }, { key: 'settings', title: '', data: { kind: 'settings', ref: 'book:people' } }] as const) app.hist.push(e);
  app.install();
  const { nav, openIn } = paneNav('v0');
  try {
    for (const type of ['mouseup', 'auxclick']) window.dispatchEvent(new MouseEvent(type, { button: 3, cancelable: true }));
    await settle();
    expect(uiState.settings).toBeNull();
    expect(app.hist.current?.key).toBe('book:' + id);
    expect(openIn).not.toHaveBeenCalled();
  } finally {
    nav.destroy();
    app.destroy();
    app.drop();
  }
});

it('an invite link just created is asked about until it is copied; changing tab keeps it', async () => {
  const copy = vi.fn(async () => {});
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText: copy } }));
  const make = vi.spyOn(vaultMembers, 'createInvite').mockResolvedValue({ token: 'tok', url: 'https://lumi.work.com/i/tok' } as never);
  await open('book:people');
  await until(() => page()!.querySelector('.invite-bar button'), 'the invites');
  page()!.querySelector<HTMLElement>('.invite-bar button')!.click();
  await settle();
  const role = page()!.querySelector<HTMLSelectElement>('.create-form select')!;
  role.value = role.options[1]!.value;
  role.dispatchEvent(new Event('change', { bubbles: true }));
  page()!.querySelector<HTMLFormElement>('.create-form')!.requestSubmit();
  await until(() => page()!.querySelector('.created-row'), 'the link');
  const link = q('[data-testid="invite-link"]') as HTMLInputElement;
  expect(document.activeElement).toBe(link); // in view and selected, not back at the tab
  expect(link.value.slice(link.selectionStart!, link.selectionEnd!)).toBe('https://lumi.work.com/i/tok');
  q('#vs-tab-people')!.focus();
  await key('3');
  expect(q('[data-testid="settings-drop"]')).toBeNull();
  await key('1');
  expect(page()!.querySelector<HTMLInputElement>('.created-row input')!.value).toContain('/i/tok');
  await key('Escape');
  expect(q('[data-testid="settings-drop"]')!.textContent).toContain('só aparece uma vez');
  await key('n');
  page()!.querySelector<HTMLElement>('.created-row button')!.click();
  await settle();
  expect(copy).toHaveBeenCalled();
  q('#vs-tab-people')!.focus();
  await key('1');
  await key('Escape');
  expect(uiState.settings).toBeNull();
  make.mockRestore();
  vi.unstubAllGlobals();
});

describe('the keys of a tab', () => {
  const HOOKS = '/api/vaults/v1/webhooks';
  const hook = { id: 'h1', owner_id: 'u1', host: 'hooks.example.com', url_masked: 'https://hooks.example.com/…', types: ['note.*'], filter: {}, scope: 'ids', ordered: false, status: 'active', sub_seq: 1, created_at: '2026-12-17T10:00:00Z', pending: 0, dead: 0 };
  beforeEach(() => {
    const api = new FakeAIApi()
      .on(`GET ${HOOKS}`, { status: 200, body: { items: [hook] } })
      .on(`POST ${HOOKS}/h1/rotate`, { status: 200, body: { subscription: hook, secret: 'whsec_x' } })
      .on('GET /api/vaults/v1/event-log', { status: 200, body: { log: false, enabled: true, head: 0, floor: 0 } });
    client = vi.spyOn(books, 'clientForVault').mockReturnValue(api.client);
  });
  let client: { mockRestore(): void } | null = null;
  afterEach(() => (client?.mockRestore(), (client = null)));
  const btn = (label: string) => [...page()!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent!.trim() === label)!;
  async function hooks(): Promise<void> {
    await open('book:integrations');
    await until(() => q('[data-testid="webhook-row"]'), 'the integrations');
  }

  it('Integrações: `a` opens the form, from the tab and from a row; Esc closes only the form', async () => {
    await hooks();
    for (const from of ['#vs-tab-integrations', '[data-testid="webhook-row"]']) {
      q(from)!.focus();
      await key('a');
      expect(q('[data-testid="webhook-form"]')).not.toBeNull();
      expect(at().tagName).toBe('INPUT');
      await key('Escape');
      expect(q('[data-testid="webhook-form"]')).toBeNull();
      expect(uiState.settings).not.toBeNull();
    }
    // The screen's own keys still work inside the tab.
    q('[data-testid="webhook-row"]')!.focus();
    await key('[');
    expect(tabOn()).toBe('vs-tab-projects');
    await key('1');
  });

  it('Esc on an open question closes the question, not the screen; a secret shown once is asked about', async () => {
    await hooks();
    btn('Excluir').click();
    await settle();
    expect(q('[data-testid="row-question"]')).not.toBeNull();
    expect(document.activeElement).toBe(btn('Cancelar'));
    await key('Escape');
    expect(q('[data-testid="row-question"]')).toBeNull();
    expect(uiState.settings).not.toBeNull();
    btn('Rotacionar segredo')?.click();
    await settle();
    (q('.confirm .link') as HTMLElement).click();
    await until(() => q('[data-testid="webhook-secret"]'), 'the secret');
    await key('Escape');
    q('#vs-tab-integrations')!.focus();
    await key('Escape');
    expect(q('[data-testid="webhook-secret"]')).not.toBeNull();
    q('[data-testid="settings-back"]')!.click();
    await settle();
    expect(q('[data-testid="settings-drop"]')!.textContent).toContain('só aparece uma vez');
    await key('n');
    q('[data-testid="webhook-secret-done"]')!.click();
    await settle();
    q('#vs-tab-integrations')!.focus();
    await key('1');
    await key('Escape');
    expect(uiState.settings).toBeNull();
  });

  it('a click into the page takes the keys there', async () => {
    await open('book:people');
    await until(() => page()!.querySelector('[data-testid="person-row"]'), 'the people');
    await key('h');
    expect(at()).toBe(openEntry());
    const row = page()!.querySelectorAll<HTMLElement>('[data-testid="person-row"]')[0]!;
    row.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    row.focus();
    await key('j');
    expect(at()).toBe(page()!.querySelectorAll('[data-testid="person-row"]')[1]);
    // On plain text the browser focuses the screen itself.
    await key('h');
    q('#vs-title')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    q('[data-testid="settings-view"]')!.focus();
    await key(']');
    expect(tabOn()).toBe('vs-tab-roles');
    await key('1');
    expect(openEntry()!.getAttribute('aria-current')).toBe('page');
  });
});
