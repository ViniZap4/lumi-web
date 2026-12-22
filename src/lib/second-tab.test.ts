// @vitest-environment jsdom
//
// H2: an account that is not remembered lives in one tab. Another tab
// starts without it, and may not delete what the first is still writing.
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountRegistry, accounts as appAccounts } from './accounts.svelte.ts';
import { BooksStore, books as appBooks } from './books.svelte.ts';
import { addPending, draftOf, pendingOf, saveDraft } from './conv-local.ts';
import { sweepBoot } from './forget-book.ts';
import { ORPHAN_DIRTY_RETENTION_MS, OfflineStore, scopeKey } from './offline-store.ts';
import { OfflineCoordinator } from './offline.svelte.ts';
import { addPending as addCapture, loadPending, newPending } from './projects2/pending.ts';
import { MemoryStore } from './storage.ts';

const ANA = scopeKey('https://a.example', 'u-ana');
class Tab implements Storage {
  m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, v); }
}
let durable: MemoryStore;
let db: OfflineStore;
/** One tab of this browser: its own session storage, the rest shared. */
async function start(tab: Tab): Promise<{ accounts: AccountRegistry; offline: OfflineCoordinator }> {
  const accounts = new AccountRegistry({ durable, tab, legacy: new Tab() });
  await accounts.init();
  const books = new BooksStore({ accounts, durable, tab });
  await books.init();
  return { accounts, offline: new OfflineCoordinator({ store: db, accounts, books }) };
}
const texts = () => [draftOf(ANA, 'v1', 'n1').text, ...pendingOf(ANA, 'v1', 'n1').map((p) => p.args.body), ...loadPending(ANA, 'v1').map((p) => p.line)];
const ALL = ['rascunho', 'pendente', '!bug offline'];
const first = new Tab();

beforeEach(async () => {
  vi.restoreAllMocks();
  localStorage.clear();
  first.clear();
  durable = new MemoryStore();
  db = new OfflineStore(new IDBFactory());
  const { accounts } = await start(first);
  await accounts.add({ server_url: 'https://a.example', username: 'ana', user_id: 'u-ana', display_name: 'Ana', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: false }, 'tk');
  saveDraft(ANA, 'v1', 'n1', { text: 'rascunho', re: null });
  addPending(ANA, 'v1', 'n1', { key: 'k', op: 'comment.add', args: { body: 'pendente' }, at: 1 });
  addCapture(ANA, 'v1', { ...newPending('!bug offline', {}), at: 1 });
});

describe('a start that does not know the account', () => {
  it('a second tab keeps the drafts, comments and captures of the first, for 14 days', async () => {
    const t0 = Date.now();
    const second = await start(new Tab());
    expect(second.accounts.list).toEqual([]);
    await second.offline.sweep();
    expect(texts()).toEqual(ALL);
    // The first tab starts again: they have an account after all.
    const clock = vi.spyOn(Date, 'now').mockReturnValue(t0 + ORPHAN_DIRTY_RETENTION_MS);
    await (await start(first)).offline.sweep();
    await (await start(new Tab())).offline.sweep();
    expect(texts()).toEqual(ALL);
    clock.mockReturnValue(t0 + 2 * ORPHAN_DIRTY_RETENTION_MS + 1);
    await (await start(new Tab())).offline.sweep();
    expect(texts()).toEqual(['']);
  });

  it('a read of the accounts that failed sweeps nothing, however old', async () => {
    const rep = { origin: 'https://a.example', userID: 'u-ana', vaultID: 'v1', noteID: 'n1' };
    await db.saveReplica(rep, { localClients: [1], merge: () => ({ state: new Uint8Array(4), text: 'x', dirty: false }) });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10 * ORPHAN_DIRTY_RETENTION_MS);
    vi.spyOn(durable, 'getAll').mockRejectedValue(new Error('blocked'));
    for (let i = 0; i < 2; i++) {
      const t = await start(new Tab());
      expect(t.accounts.unread).toBe(true);
      await t.offline.sweep();
      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10 * ORPHAN_DIRTY_RETENTION_MS);
    }
    expect(texts()).toEqual(ALL);
    expect(await db.listReplicas()).toHaveLength(1);
  });

  it('nor its places and recents', async () => {
    localStorage.setItem('lumi.recents.v1:https://a.example#ana', JSON.stringify([{ vault: 'v1', note: 'n', title: 't', kind: 'markdown', at: '' }]));
    localStorage.setItem('lumi.scroll.v1:v1', '{}');
    appBooks.complete = true;
    appAccounts.unread = true;
    await sweepBoot();
    expect(localStorage.getItem('lumi.recents.v1:https://a.example#ana')).not.toBeNull();
    expect(localStorage.getItem('lumi.scroll.v1:v1')).not.toBeNull();
    appAccounts.unread = false;
    await sweepBoot(); // read, and nobody there: no better
    expect(localStorage.getItem('lumi.scroll.v1:v1')).not.toBeNull();
    await appAccounts.add({ server_url: 'https://b.example', username: 'bia', user_id: 'u-bia', display_name: 'Bia', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: false }, 'tk');
    await sweepBoot();
    expect(localStorage.getItem('lumi.scroll.v1:v1')).toBeNull();
    appBooks.complete = false;
    await appAccounts.forget('https://b.example#bia');
  });
});
