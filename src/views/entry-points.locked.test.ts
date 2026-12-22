// @vitest-environment jsdom
//
// Every way to add or name a server in a fixed-server build (LUMI-365):
// "Adicionar servidor" reads "Adicionar conta" and no server is named.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount, type Component } from 'svelte';

vi.hoisted(() => {
  vi.stubEnv('VITE_LUMI_SERVER_LOCKED', 'true');
  vi.stubEnv('VITE_LUMI_SERVER_URL', 'https://lumi.example.com');
});

import AccountChip from '../components/AccountChip.svelte';
import AccountSwitcher from '../components/AccountSwitcher.svelte';
import AccountSection from './settings/AccountSection.svelte';
import EntryPage from './settings/EntryPage.svelte';
import FederationTab from '../components/vault-settings/FederationTab.svelte';
import IntegrationsTab from '../components/vault-settings/IntegrationsTab.svelte';
import SyncStatusPanel from '../components/SyncStatusPanel.svelte';
import SettingsView from './SettingsView.svelte';
import HomeView from './HomeView.svelte';
import VaultsView from './VaultsView.svelte';
import { accounts, type Account } from '../lib/accounts.svelte.ts';
import { books } from '../lib/books.svelte.ts';
import { uiState } from '../lib/uistate.svelte.ts';
import { setLocale } from '../lib/i18n/core.svelte.ts';
import { SECTION_LABELS } from '../lib/settings/ui.ts';
import { REG } from '../lib/settings/screen-model.ts';

const S = 'https://lumi.example.com';
const at = '2026-01-01T00:00:00Z';
const acct = (username: string): Account => ({ key: `${S}#${username}`, server_url: S, username, user_id: 'u-' + username, display_name: username, added_at: at, expires_at: null, remember: true, status: 'ok', statusReason: null });
const book = (id: string, account: string) => ({ id, name: id.toUpperCase(), kind: 'bound' as const, server_url: S, account, vault_id: 'v-' + id, sort: 1, added_at: at, last_opened_at: null });

let cmp: Record<string, any> | null = null;
let target: HTMLElement;
async function show(C: unknown, props: Record<string, unknown> = {}): Promise<string> {
  target = document.body.appendChild(document.createElement('div'));
  cmp = mount(C as Component<any>, { target, props });
  for (let i = 0; i < 8; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 2));
  }
  flushSync();
  const attrs = [...document.querySelectorAll('[title],[aria-label],[placeholder]')].flatMap((e) => ['title', 'aria-label', 'placeholder'].map((a) => e.getAttribute(a) ?? ''));
  return [document.body.textContent, ...attrs].join('\n');
}
const signedIn = () => {
  accounts.list = [acct('ana'), acct('bia')];
  accounts.ready = true;
  books.list = [book('casa', 'ana'), book('lab', 'bia')];
  books.setActive('casa');
};
const NAMES_A_SERVER = /adicionar servidor|servidores|de um servidor|add server|lumi\.example\.com/i;

afterEach(async () => {
  if (cmp) void unmount(cmp);
  cmp = null;
  document.body.innerHTML = '';
  accounts.list = [];
  accounts.held = [];
  books.clear();
  uiState.closeAccountModal();
  await setLocale('pt-BR');
});

for (const lang of ['pt-BR', 'en'] as const) {
  const add = lang === 'en' ? 'Add account' : 'Adicionar conta';
  describe(lang, () => {
    for (const [name, C, props] of [
      ['Início', HomeView, {}],
      ['Livros', VaultsView, {}],
      ['the account switcher', AccountSwitcher, { onclose: () => {} }],
      ['Settings > Conta', AccountSection, { show: () => true, onclose: () => {} }],
    ] as const) {
      it(`${name}: signed in and empty`, async () => {
        await setLocale(lang);
        signedIn();
        expect(await show(C, props)).not.toMatch(NAMES_A_SERVER);
        void unmount(cmp!);
        document.body.innerHTML = '';
        books.clear();
        const empty = await show(C, props);
        expect(empty).not.toMatch(NAMES_A_SERVER);
        const btn = [...document.querySelectorAll<HTMLElement>('button, [role="option"]')].find((b) => b.textContent?.includes(add));
        expect(btn, 'the add entry').toBeTruthy();
        btn!.click();
        flushSync();
        expect(uiState.accountModal).toEqual({ server: null, username: null });
      });
    }
  });
}

describe.each(['pt-BR', 'en'] as const)('settings, %s', (lang) => {
  const eva = { server_url: 'https://other.example', username: 'eva', user_id: 'u-eva', display_name: 'Eva', added_at: at, expires_at: null, remember: true };
  it('the list of accounts and books names no server and lists nothing held', async () => {
    await setLocale(lang);
    signedIn();
    accounts.held = [eva];
    uiState.openSettings('accounts');
    const text = await show(SettingsView);
    expect(document.querySelectorAll('[data-entry^="acct:"]')).toHaveLength(2);
    expect(document.querySelectorAll('[data-entry^="book:"]')).toHaveLength(2);
    expect(document.querySelector('[data-entry="book:lab"]')?.textContent).toContain('@bia');
    expect(text).not.toMatch(NAMES_A_SERVER);
    expect(text).not.toMatch(/other\.example|@?eva\b/i);
    uiState.closeSettings();
  });

  it('the search says no address, and does not find by it', async () => {
    await setLocale(lang);
    signedIn();
    accounts.list = [acct('ana'), acct('bia'), { ...acct('caio'), status: 'needs_login' as const }];
    uiState.openSettings('general');
    await show(SettingsView);
    const search = async (text: string) => {
      const box = document.querySelector<HTMLInputElement>('[data-testid="settings-search"]')!;
      box.focus();
      box.value = text;
      box.dispatchEvent(new Event('input', { bubbles: true }));
      await vi.waitFor(() => expect(document.querySelector('[data-place], .empty')).not.toBeNull());
      flushSync();
      const places = [...document.querySelectorAll<HTMLElement>('[data-place]')];
      return { ids: places.map((p) => p.dataset.place), text: places.map((p) => p.textContent).join('\n') };
    };
    await search('tarefas'); // loads the places
    for (const [query, id] of [['@ana', `acct:${S}#ana`], ['@caio', `acct:${S}#caio`], ['casa', 'book:casa'], [lang === 'en' ? 'roles casa' : 'papeis casa', 'book:casa/roles']] as const) {
      const r = await search(query);
      expect(r.ids, query).toContain(id);
      expect(r.text).not.toMatch(NAMES_A_SERVER);
      expect(r.text).not.toMatch(/\{|\b(em|at)\s*$/m);
    }
    expect((await search('lumi.example')).ids).toEqual([]);
    uiState.closeSettings();
  });

  it('the page of an account and of a book, signed in and expired', async () => {
    await setLocale(lang);
    signedIn();
    const props = { now: `${S}#ana`, onbook: () => {}, onswitch: () => {} };
    for (const account of [acct('ana'), acct('bia'), { ...acct('bia'), status: 'needs_login' as const }]) {
      for (const b of [null, book('lab', 'bia')]) {
        const text = await show(EntryPage, { ...props, account, book: b });
        expect(text).toContain(b ? '@bia' : account.username);
        expect(text).not.toMatch(NAMES_A_SERVER);
        void unmount(cmp!);
        document.body.innerHTML = '';
      }
    }
    cmp = null;
  });

  it('Federação, Integrações and the sync details do not name this server', async () => {
    await setLocale(lang);
    signedIn();
    const s = { canFederate: true, canManageMembers: true, canManageVault: true, fedMemberKey: '', fedMemberRoleID: '' };
    for (const [C, props] of [
      [FederationTab, { s }],
      [IntegrationsTab, { s }],
      [SyncStatusPanel, { book: books.list[0], status: { state: 'offline', pending: true }, onclose: () => {}, ondismiss: () => {} }],
    ] as const) {
      expect(await show(C, props)).not.toContain('lumi.example.com');
      if (C === SyncStatusPanel) expect([...document.querySelectorAll('dt')].map((d) => d.textContent)).not.toContain(lang === 'en' ? 'server' : 'servidor');
      void unmount(cmp!);
      document.body.innerHTML = '';
    }
    cmp = null;
  });
});

it('the chip names the account only', async () => {
  signedIn();
  expect(await show(AccountChip)).not.toMatch(NAMES_A_SERVER);
  expect(target.textContent).toContain('@ana');
});

it('the settings screen names accounts, not servers', () => {
  expect(SECTION_LABELS.accounts['pt-BR']).toBe('Contas');
  expect(REG.byId.get('accounts.add')!.help['pt-BR']).toBe('Entra com outra conta.');
});

it('Settings > Conta says what is held for other servers, and lists none of it', async () => {
  signedIn();
  accounts.held = [{ server_url: 'https://other.example', username: 'eva', user_id: 'u-eva', display_name: 'Eva', added_at: at, expires_at: null, remember: true }];
  const text = await show(AccountSection, { show: () => true, onclose: () => {} });
  expect(document.querySelector('[data-testid="accounts-held"]')?.textContent).toMatch(/^1 conta de outro servidor está guardada/);
  expect(text).not.toContain('eva');
  expect(text).not.toContain('other.example');
});

it('no string of either language offers another server (palette, keys and legends included)', async () => {
  const pt = import.meta.glob<{ messages: unknown }>(['../lib/i18n/catalog/*.ts', '!../lib/i18n/catalog/*.en.ts'], { eager: true });
  const en = import.meta.glob<{ default: unknown }>('../lib/i18n/catalog/*.en.ts', { eager: true });
  const flat = (x: unknown): string[] => (typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(flat) : []);
  const all = [...Object.values(pt).flatMap((m) => flat(m.messages)), ...Object.values(en).flatMap((m) => flat(m.default))];
  expect(all.length).toBeGreaterThan(2000);
  expect(all.filter((s) => /(adicionar|trocar|ligar.*de um|contas e) servidor|(add|switch|book from a|accounts (and|&)) server/i.test(s))).toEqual([]);
});
