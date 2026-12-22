// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { orgLinkCode, parseDeepLink } from './deeplink.ts';
import { organizationDomain } from './multi-org-api.ts';
import { peopleOfPeer, waitsForResume } from './federation-view.ts';
import type { FederatedMember, Federation } from './types.ts';
import App from '../App.svelte';
import { accounts } from './accounts.svelte.ts';
import { uiState } from './uistate.svelte.ts';
import './forget-book.ts';
import './nav/app-nav.svelte.ts';

describe('the domain of an organization', () => {
  it.each([
    ['ana@acme.example', 'acme.example'], [' Acme.Example. ', 'acme.example'], ['"a@b"@acme.example', 'acme.example'],
    ['Ana <ana@acme.example>', 'acme.example'], ['ana@bücher.example', 'xn--bcher-kva.example'],
  ])('%s → %s', (typed, domain) => expect(organizationDomain(typed)).toBe(domain));
  it.each(['', 'ana@', 'acme', 'ana', '10.0.0.1', '1.2', 'https://acme.example/x', 'acme.example/x', 'a b.example', 'acme.example:8080', '%61cme.example', '-a.example', 'ana@acme.example extra'])('%j is none', (typed) => expect(organizationDomain(typed)).toBeNull());
});

it('the link of an organization', () => {
  expect(orgLinkCode('#/entrar/abc_-9')).toBe('abc_-9');
  expect(orgLinkCode('#/entrar/abc?x=1')).toBe('abc');
  expect(orgLinkCode('#/entrar/')).toBe('');
  for (const h of ['', '#/entrar', '#/b/entrar/x', '#/x/entrar/abc']) expect(orgLinkCode(h)).toBeNull();
  expect(parseDeepLink('#/entrar/abc')).toBeNull();
});

it('a link waits for its resume only when the book changed organization', () => {
  const f = { id: 'f', status: 'active', paused: true, pause_reason: 'org_changed', peer_url: 'https://peer.example/' } as Federation;
  expect(waitsForResume(f)).toBe(true);
  expect([{ pause_reason: undefined }, { paused: false }, { status: 'revoked' as const }, { pause_reason: 'admin' }].map((x) => waitsForResume({ ...f, ...x }))).toEqual([false, false, false, false]);
  const m = ['ana@https://peer.example', 'bia@https://peer.example:8443', 'caio@https://other.example'].map((member_key) => ({ member_key }) as FederatedMember);
  expect(peopleOfPeer(f, m).map((x) => x.member_key)).toEqual(['ana@https://peer.example']);
});

describe('the address', () => {
  let app: Record<string, unknown> | null = null;
  let asked: string[] = [];
  let sso_find = true;
  const start = () => {
    asked = [];
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    vi.stubGlobal('fetch', async (u: string) => {
      asked.push(String(u) + '|' + location.href);
      const body = String(u).endsWith('/find') ? { providers: [{ id: 'p', display_name: 'Acme' }] } : { protocol: 1, vaults: [], sso_find };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    app = mount(App, { target: document.body });
    flushSync();
  };
  afterEach(async () => {
    if (app) await unmount(app);
    app = null;
    uiState.closeAccountModal();
    for (const a of [...accounts.list]) await accounts.forget(a.key);
    vi.unstubAllGlobals();
  });

  it('loses the code before anything is asked of a server', async () => {
    history.replaceState(null, '', '/?x=1#/entrar/s3cr3t');
    start();
    expect(location.href).not.toContain('s3cr3t');
    expect(location.search).toBe('?x=1');
    await vi.waitFor(() => expect(asked.some((a) => a.includes('/sso/find|'))).toBe(true), { timeout: 15_000 });
    expect(asked.join()).not.toContain('s3cr3t');
    // And in a window already open.
    location.hash = '#/entrar/0utr0';
    await vi.waitFor(() => expect(asked.filter((a) => a.includes('/sso/find|'))).toHaveLength(2));
    expect(location.href + asked.join()).not.toContain('0utr0');
    history.replaceState(null, '', '/');
  });

  it.each([[true], [false]])('somebody signed in: the "add" window opens only when the server finds organizations (%s)', async (yes) => {
    sso_find = yes;
    await accounts.add({ server_url: 'https://ana.example', username: 'ana', user_id: 'ana', display_name: 'ana', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: false }, 'tk');
    history.replaceState(null, '', '/#/entrar/s3cr3t');
    start();
    expect(location.hash).toBe('');
    if (yes) await vi.waitFor(() => expect(uiState.accountModal).not.toBeNull(), { timeout: 10_000 });
    else {
      await vi.waitFor(() => expect(uiState.orgCode).toBeNull(), { timeout: 10_000 });
      expect(uiState.accountModal).toBeNull();
      expect(asked.some((a) => a.includes('/sso/find|'))).toBe(false);
    }
  });
});
