// @vitest-environment jsdom
// SPEC-NAVEGACAO §1.3 (LGPD): one account of several signed out, with no
// book on screen: its books leave the app history, and its notes the pane
// histories a reload would bring back.
import { afterEach, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { accounts } from '../accounts.svelte.ts';
import { books } from '../books.svelte.ts';
// What removing an account loads on its way: here before the test ends.
import '../home/recents.ts';
import '../../views/vault/nav.svelte.ts';
import { APP_NAV_KEY, AppNav } from './app-nav.svelte.ts';

const kept = 'lumi.nav.v1:';
const entry = (vault: string, note: string) => ({ key: `${vault}/${note}`, title: note, data: { vault, note, tab: null, app: null } });
const nav = new AppNav();
afterEach(async () => {
  nav.destroy();
  books.clear();
  for (const a of [...accounts.list]) await accounts.forget(a.key);
  await new Promise((r) => setTimeout(r, 0));
  sessionStorage.clear();
});

it('its books and notes are gone at once, and only they', async () => {
  for (const u of ['ana', 'bia']) {
    await accounts.add({ server_url: `https://${u}.example`, username: u, user_id: u, display_name: u, added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: false }, 'tk');
    books.addCreated({ id: 'v-' + u, name: 'Livro ' + u, slug: u, created_by: u, created_at: '', owner_user_id: u }, `https://${u}.example#${u}`);
  }
  nav.install();
  for (const u of ['ana', 'bia']) {
    books.setActive(books.bookForVault('v-' + u)!.id);
    flushSync();
  }
  books.openHome();
  flushSync();
  sessionStorage.setItem(kept + 'v-ana', JSON.stringify({ entries: [entry('v-ana', 'x')], index: 0 }));
  sessionStorage.setItem(kept + 'v-bia', JSON.stringify({ entries: [entry('v-ana', 'x'), entry('v-bia', 'y')], index: 1 }));
  const bia = books.bookForVault('v-bia')!.id;
  expect(sessionStorage.getItem(APP_NAV_KEY)).toContain('Livro ana');

  books.removeAccount('https://ana.example#ana');
  flushSync();
  expect(nav.hist.entries.map((e) => e.key)).toEqual(expect.arrayContaining(['book:' + bia, 'home']));
  expect(JSON.stringify(nav.hist)).not.toContain('Livro ana');
  expect(sessionStorage.getItem(APP_NAV_KEY)).not.toContain('Livro ana');
  expect(sessionStorage.getItem(kept + 'v-ana')).toBeNull();
  expect(JSON.parse(sessionStorage.getItem(kept + 'v-bia')!)).toEqual({ entries: [entry('v-bia', 'y')], index: 0 });
});
