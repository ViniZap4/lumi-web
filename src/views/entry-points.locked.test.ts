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
