// @vitest-environment jsdom
//
// "Trocar servidor" with unsent edits (LUMI-363): the previous account sends
// its own while it is signed in; when it needs a sign-in, the switch says that
// they wait on this device, before it happens.

import 'fake-indexeddb/auto';
import { afterEach, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import SyncStatusPanel from './SyncStatusPanel.svelte';
import { accounts } from '../lib/accounts.svelte.ts';
import { books } from '../lib/books.svelte.ts';
import { offline } from '../lib/offline.svelte.ts';
import { sync } from '../lib/sync.svelte.ts';

const A = 'https://a.example';
const B = 'https://b.example';
let cmp: Record<string, unknown> | null = null;
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  document.body.innerHTML = '';
});

it('counts the notes the server no longer shows, and names none', async () => {
  const at = '2026-01-01T00:00:00Z';
  await accounts.add({ server_url: A, username: 'ana', user_id: 'u-ana', display_name: 'Ana', added_at: at, expires_at: null, remember: false }, 'tok');
  const book = { id: 'casa', name: 'Casa', kind: 'bound' as const, server_url: A, account: 'ana', vault_id: 'v', sort: 1, added_at: at, last_opened_at: null };
  books.list = [book];
  cmp = mount(SyncStatusPanel, { target: document.body, props: { book, status: sync.statusOf(book), ondismiss: () => {} } as never });
  flushSync();
  const line = () => document.querySelector('[data-testid="sync-withheld"]')?.textContent;
  expect(line()).toBeUndefined();
  offline.withheld = { [`${offline.scopeForVault('v')}|v`]: ['plano-secreto', 'outra'] };
  flushSync();
  expect(line()).toMatch(/^2 notas guardadas neste aparelho/);
  expect(document.body.textContent).not.toContain('plano-secreto');
  offline.withheld = {};
});

it('names the account only when its unsent edits have to wait', async () => {
  const at = '2026-01-01T00:00:00Z';
  await accounts.add({ server_url: A, username: 'ana', user_id: 'u-ana', display_name: 'Ana', added_at: at, expires_at: null, remember: false }, 'tok');
  const book = { id: 'casa', name: 'Casa', kind: 'bound' as const, server_url: A, account: 'ana', vault_id: 'v', sort: 1, added_at: at, last_opened_at: null };
  books.list = [book];
  books.alternates = { v: [{ server_url: B, account: 'eva', federation_role: null }] };
  offline.dirty = { [`${offline.scopeForVault('v')}|v`]: ['n1'] };
  const note = () => document.querySelector('[data-testid="switch-unsent"]');
  cmp = mount(SyncStatusPanel, { target: document.body, props: { book, status: sync.statusOf(book), ondismiss: () => {} } as never });
  flushSync();
  const btn = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Trocar servidor…')!;
  btn.click();
  flushSync();
  expect(note()).toBeNull(); // signed in: they go out by themselves
  accounts.markNeedsLogin(`${A}#ana`);
  flushSync();
  expect(note()!.textContent).toContain('@ana precisa entrar');
});
