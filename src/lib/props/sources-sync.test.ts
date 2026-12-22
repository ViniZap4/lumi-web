// The sync coordinator forgets the property sources when they may be
// stale or must leave the device: vault.updated naming `settings`,
// vault.revoked, session.ended (SPEC-PROPRIEDADES §3, §10).

import { describe, it, expect, vi, beforeEach } from 'vitest';

const forget = vi.hoisted(() => vi.fn());
vi.mock('./sources.ts', () => ({ forgetPropSources: forget }));

import { SyncCoordinator } from '../sync.svelte.ts';

const books: any = {
  list: [],
  bookForVault: (v: string) => (v === 'va' ? { id: 'b-va', vault_id: v, server_url: '', account: 'acct-a' } : null),
  accountKeyOf: (b: any) => b.account,
  applyVaultUpdate: vi.fn(),
  pushBanner: vi.fn(),
  markRevoked: vi.fn(),
  endAccount: vi.fn(),
};
const client = { getVault: vi.fn(async (id: string) => ({ id })) };
const accounts: any = { list: [], client: () => client, get: () => null, setHooks: () => {}, markNeedsLogin: vi.fn() };
const sync = new SyncCoordinator({ accounts, books, notes: { vaultID: null, refresh: async () => {}, applyChanges: () => false }, headless: true, offline: {} as any });

beforeEach(() => forget.mockClear());

describe('property sources follow the feed', () => {
  it('vault.updated forgets the book only when its settings changed', async () => {
    await sync.onEvent('acct-a', { type: 'vault.updated', vault_id: 'va', fields: ['name'] });
    expect(forget).not.toHaveBeenCalled();
    await sync.onEvent('acct-a', { type: 'vault.updated', vault_id: 'va', fields: ['settings'] });
    expect(forget).toHaveBeenCalledWith('va');
  });

  it('vault.revoked forgets the book', async () => {
    await sync.onEvent('acct-a', { type: 'vault.revoked', vault_id: 'va', reason: 'removed' });
    expect(forget).toHaveBeenCalledWith('va');
  });

  it('session.ended forgets every book', async () => {
    await sync.onEvent('acct-a', { type: 'session.ended', reason: 'logout' });
    expect(forget).toHaveBeenCalledWith();
  });
});
