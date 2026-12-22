// @vitest-environment jsdom
//
// Offline captures belong to the account that typed them (LGPD): another
// account never sees nor sends them, and none is lost without a word.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ write: vi.fn() }));
vi.mock('./p2api.ts', async (orig) => ({ ...(await orig<object>()), write: api.write }));
vi.mock('./issue-index.ts', async (orig) => ({ ...(await orig<object>()), syncIssueIndex: vi.fn(async () => []), cachedRows: vi.fn(async () => null) }));

import { accounts } from '../accounts.svelte.ts';
import { books } from '../books.svelte.ts';
import { ORPHAN_DIRTY_RETENTION_MS, scopeKey } from '../offline-store.ts';
import { tabText } from '../tab-text.ts';
import { toasts } from '../toasts.svelte.ts';
import { P2Error } from './p2api.ts';
import { modelOf } from './p2book.ts';
import { addPending, dropPending, markPending, loadPending, newPending, sweepUnowned, unownedCaptures } from './pending.ts';
import { ProjectsStore2 } from './store.svelte.ts';
// Loaded when a book goes: here before the test ends.
import '../forget-book.ts';
import { sweepConvLocal } from '../conv-local.ts';

const T = '2026-01-01T00:00:00Z';
const A = scopeKey('https://a.example', 'u-ana');
const B = scopeKey('https://b.example', 'u-bia');
const signIn = (who: 'ana' | 'bia') =>
  accounts.add({ server_url: `https://${who[0]}.example`, username: who, user_id: 'u-' + who, display_name: who, added_at: T, expires_at: null, remember: false }, 'tk');
const bind = (who: 'ana' | 'bia') => books.addCreated({ id: 'v1', name: 'L', slug: 'l', created_by: who, created_at: '', owner_user_id: who }, `https://${who[0]}.example#${who}`);
const offlineError = () => Object.assign(new P2Error('network', 'sem rede'), { offline: true });
const store = () => {
  const s = new ProjectsStore2('v1', 'P/project.md', 'me');
  s.model = modelOf(null, 'v1');
  return s;
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  api.write.mockReset();
});
afterEach(async () => {
  books.clear();
  for (const a of [...accounts.list]) await accounts.forget(a.key);
});

describe('pending captures', () => {
  it('round-trips per account and drops the key when empty', () => {
    const p = newPending('!bug x', { title: 'x' });
    addPending(A, 'v1', p);
    expect(loadPending(A, 'v1')).toEqual([p]);
    expect(loadPending(B, 'v1')).toEqual([]);
    markPending(A, 'v1', p.key, { error: 'não' });
    expect(loadPending(A, 'v1')).toEqual([{ ...p, error: 'não' }]);
    dropPending(A, 'v1', p.key);
    expect(localStorage.length).toBe(0);
    markPending(A, 'v1', p.key, { error: 'não' }); // wiped meanwhile: not written back
    expect(localStorage.length).toBe(0);
  });
  it('ignores garbage', () => {
    for (const v of ['{"a":1}', '[{"x":1}]', '{']) {
      localStorage.setItem(`lumi.p2.captures:${A}|v1`, v);
      expect(loadPending(A, 'v1')).toEqual([]);
    }
  });
  it('keys are unique', () => {
    expect(newPending('a', {}).key).not.toBe(newPending('a', {}).key);
  });
  it('a storage that refuses keeps them in the tab', () => {
    const set = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    const p = newPending('x', {});
    addPending(A, 'v1', p);
    set.mockRestore();
    expect(loadPending(A, 'v1')).toEqual([p]);
    dropPending(A, 'v1', p.key);
    expect(loadPending(A, 'v1')).toEqual([]);
  });
  it('an account that left without signing out: they wait for it, not for ever', () => {
    addPending(A, 'v1', { ...newPending('escrita há muito tempo', {}), at: 1 });
    addPending(B, 'v1', newPending('de Bia', {}));
    const t0 = 1e12;
    sweepConvLocal(new Set([B]), t0); // the count starts now, not when it was typed
    sweepConvLocal(new Set([B]), t0 + ORPHAN_DIRTY_RETENTION_MS - 1);
    expect(loadPending(A, 'v1')).toHaveLength(1);
    sweepConvLocal(new Set([B]), t0 + ORPHAN_DIRTY_RETENTION_MS);
    expect(loadPending(A, 'v1')).toEqual([]);
    expect(loadPending(B, 'v1')).toHaveLength(1);
  });
  it('a capture written here says its account did not leave: the count is off', () => {
    const t0 = 1e12;
    addPending(A, 'v1', newPending('um', {}));
    sweepConvLocal(new Set(), t0);
    addPending(A, 'v1', newPending('dois', {}));
    sweepConvLocal(new Set(), t0 + ORPHAN_DIRTY_RETENTION_MS);
    expect(loadPending(A, 'v1')).toHaveLength(2);
  });
  it('a storage that refuses: the toast says the capture is in this tab only', async () => {
    await signIn('ana');
    bind('ana');
    api.write.mockRejectedValue(offlineError());
    const set = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(await store().capture('!bug x')).toEqual({ ok: true });
    set.mockRestore();
    expect(toasts.list.at(-1)!.text).toContain('só nesta aba');
    expect(tabText.size).toBe(1);
    dropPending(A, 'v1', loadPending(A, 'v1')[0].key);
    expect(tabText.size).toBe(0);
  });
});

describe('who sends them', () => {
  it('Ana captures offline, Bia has the book: nothing is sent as Bia, and Ana still sends it', async () => {
    await signIn('ana');
    await signIn('bia');
    bind('ana');
    api.write.mockRejectedValue(offlineError());
    expect(await store().capture('!bug de Ana')).toEqual({ ok: true });
    expect(loadPending(A, 'v1').map((p) => p.line)).toEqual(['!bug de Ana']);

    const id = books.bookForVault('v1')!.id;
    books.switchServer(id, { server_url: 'https://b.example', account: 'bia', federation_role: null });
    api.write.mockReset().mockResolvedValue({ changeset: 'c', results: [{ ok: true, result: {} }] });
    const asBia = store();
    expect(asBia.pending).toEqual([]);
    await asBia.flush();
    expect(api.write).not.toHaveBeenCalled();
    expect(loadPending(A, 'v1')).toHaveLength(1);

    books.switchServer(id, { server_url: 'https://a.example', account: 'ana', federation_role: null });
    await store().flush();
    expect(api.write).toHaveBeenCalledTimes(1);
    expect(loadPending(A, 'v1')).toEqual([]);
  });

  it('a view that stays open while the book changes account stops at once', async () => {
    await signIn('ana');
    await signIn('bia');
    bind('ana');
    for (const l of ['um', 'dois']) addPending(A, 'v1', newPending(l, { title: l }));
    const s = store();
    expect(s.pending).toHaveLength(2);
    api.write.mockImplementation(async () => {
      books.switchServer(books.bookForVault('v1')!.id, { server_url: 'https://b.example', account: 'bia', federation_role: null });
      return { changeset: 'c', results: [{ ok: true, result: {} }] };
    });
    await s.flush();
    expect(api.write).toHaveBeenCalledTimes(1);
    expect(loadPending(A, 'v1').map((p) => p.line)).toEqual(['dois']);
    expect(s.pending).toEqual([]);
  });

  it('a signed-out author: the capture is not queued behind the wipe', async () => {
    await signIn('ana');
    bind('ana');
    const s = store();
    api.write.mockImplementation(async () => {
      books.clear();
      await accounts.forget('https://a.example#ana');
      throw offlineError();
    });
    expect((await s.capture('!bug x')).ok).toBe(false); // the line stays typed
    expect(loadPending(A, 'v1')).toEqual([]);
  });

  it('captures without an author are never sent, and shown only in a project of their book', async () => {
    localStorage.setItem('lumi.p2.pending:v1', JSON.stringify([newPending('!bug antigo', { title: 'antigo' })]));
    localStorage.setItem('lumi.p2.pending:v2', JSON.stringify([newPending('de outro livro', {})]));
    await signIn('bia');
    bind('bia');
    const s = store();
    await s.flush();
    expect(api.write).not.toHaveBeenCalled();
    expect(s.pending).toEqual([]);
    expect(s.orphans!.items.map((o) => o.text)).toEqual(['!bug antigo']);
    s.dropOrphans();
    expect(s.orphans).toBeNull();
    expect(localStorage.getItem('lumi.p2.pending:v1')).toBeNull();
    expect(localStorage.getItem('lumi.p2.pending:v2')).toContain('de outro livro');
  });

  it('nor shown to who cannot open the book: revoked, session over, book not listed', async () => {
    localStorage.setItem('lumi.p2.pending:v1', JSON.stringify([newPending('!bug antigo', {})]));
    expect(store().orphans).toBeNull(); // nobody signed in
    await signIn('bia');
    expect(store().orphans).toBeNull();
    bind('bia');
    const s = store();
    const bia = 'https://b.example#bia';
    expect(s.orphans).not.toBeNull();
    books.markRevoked('v1', bia, 'removed');
    expect(s.orphans).toBeNull();
    books.clearRevoked('v1');
    expect(s.orphans).not.toBeNull();
    accounts.markNeedsLogin(bia, 'expirou');
    expect(s.orphans).toBeNull();
    expect(localStorage.getItem('lumi.p2.pending:v1')).toContain('!bug antigo');
  });

  it('they go 14 days after this version first saw them, not after they were written', () => {
    const k = 'lumi.p2.pending:v1';
    const T14 = ORPHAN_DIRTY_RETENTION_MS;
    localStorage.setItem(k, JSON.stringify([{ ...newPending('antigo', {}), at: 1 }]));
    const t0 = 1e12;
    sweepUnowned(t0);
    expect(unownedCaptures('v1', t0)).toMatchObject({ until: t0 + T14, items: [{ text: 'antigo' }] });
    sweepUnowned(t0 + 5); // seen again: the count does not start over
    expect(unownedCaptures('v1', t0 + 5)!.until).toBe(t0 + T14);
    expect(unownedCaptures('v1', t0 + T14)).toBeNull(); // a tab left open
    sweepUnowned(t0 + T14 - 1);
    expect(localStorage.getItem(k)).not.toBeNull();
    sweepUnowned(t0 - 1000); // the clock was set back
    expect(unownedCaptures('v1', t0)!.until).toBe(t0 - 1000 + T14);
    sweepUnowned(t0 + T14);
    expect(localStorage.getItem(k)).toBeNull();
  });
});
