// Sync coordinator → AI shell routing (SPEC-AI §7, SPEC-LIVROS §2.4.4):
// ai.changeset only for books bound to the account the event came on;
// ai.confirm for the account whatever the book; vault.updated naming
// ai_policy refreshes the banner; hello re-reads pending confirmations.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const shell = vi.hoisted(() => ({ onFeed: vi.fn(), onHello: vi.fn(), checkPolicy: vi.fn(async () => {}) }));
vi.mock('./ai-shell.svelte.ts', () => ({ aiShell: shell }));

import { SyncCoordinator } from './sync.svelte.ts';

const bound = new Map([['va', 'acct-a'], ['vb', 'acct-b']]);
const books: any = {
  list: [],
  bookForVault: (v: string) => (bound.has(v) ? { id: `b-${v}`, vault_id: v, server_url: '', account: bound.get(v) } : null),
  accountKeyOf: (b: any) => b.account,
  applyVaultUpdate: vi.fn(),
  pushBanner: vi.fn(),
};
const client = { getVault: vi.fn(async (id: string) => ({ id })) };
const accounts: any = { list: [], client: () => client, get: () => null, setHooks: () => {} };
const sync = new SyncCoordinator({ accounts, books, notes: { vaultID: null, refresh: async () => {}, applyChanges: () => false }, headless: true, offline: {} as any });

beforeEach(() => {
  shell.onFeed.mockClear();
  shell.checkPolicy.mockClear();
});

describe('ai.* routing', () => {
  it('ai.changeset reaches the shell only on the account the book is bound to', async () => {
    const ev = { type: 'ai.changeset', vault_id: 'va', changeset_id: 'c1', origin: 'ai:mcp', user_id: 'u', ops: [], notes: [] } as const;
    await sync.onEvent('acct-b', ev as any); // alternate account: ignored
    expect(shell.onFeed).not.toHaveBeenCalled();
    await sync.onEvent('acct-a', ev as any);
    expect(shell.onFeed).toHaveBeenCalledWith('acct-a', ev);
  });

  it('ai.confirm reaches the shell for any book', async () => {
    const ev = { type: 'ai.confirm', confirmation_id: 'x', vault_id: 'unknown', token_name: '', runtime: 'mcp', ops: [], notes: [], reasons: [], adds_remote_urls: false, expires_at: '' } as const;
    await sync.onEvent('acct-a', ev as any);
    expect(shell.onFeed).toHaveBeenCalledWith('acct-a', ev);
  });

  it('vault.updated with ai_policy refreshes the policy (forced)', async () => {
    await sync.onEvent('acct-a', { type: 'vault.updated', vault_id: 'va', fields: ['name'] });
    expect(shell.checkPolicy).not.toHaveBeenCalled();
    await sync.onEvent('acct-a', { type: 'vault.updated', vault_id: 'va', fields: ['ai_policy'] });
    expect(shell.checkPolicy).toHaveBeenCalledWith('va', client, true);
  });

  it('hello lets the shell re-read pending confirmations', async () => {
    await sync.onEvent('acct-a', { type: 'hello', protocol: 1, vaults: [] });
    expect(shell.onHello).toHaveBeenCalledWith('acct-a');
  });
});
