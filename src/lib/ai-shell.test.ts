// AI shell (SPEC-AI §4.1 banner, §7 feed, §11 lazy): the banner rule,
// per-tab dismissal, the once-per-session policy fetch, the feed parse
// and routing, and that nothing loads while AI is unused.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AIShell, aiBannerText, AI_HINT_KEY, type AIPolicyView } from './ai-shell.svelte.ts';
import { parseFeedEvent } from './feed.ts';
import { FakeAIApi } from '../test/fake-ai-api.ts';
import { setAIHint } from './ai/settings.svelte.ts';
import { normalizeAIEvent } from './ai/inbox.svelte.ts';
import { createClient } from './api.ts';

const view = (p: Partial<AIPolicyView>): AIPolicyView => ({ policy: null, effective: 'off', shared: false, ...p });

function fakeInbox() {
  const aiInbox = { onFeed: vi.fn(), loadPending: vi.fn(async () => {}) };
  const loader = vi.fn(async () => ({ aiInbox }) as any);
  return { aiInbox, loader };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('aiBannerText (SPEC-AI §4.1)', () => {
  it('personal books never get a banner', () => {
    expect(aiBannerText(view({ effective: 'allowed', shared: false }))).toBeNull();
  });
  it('shared books with AI off get none', () => {
    expect(aiBannerText(view({ effective: 'off', shared: true }))).toBeNull();
    expect(aiBannerText(null)).toBeNull();
  });
  it('shared + read / allowed name who set it and the mode', () => {
    expect(aiBannerText(view({ policy: 'read', effective: 'read', shared: true, set_by_username: 'ana' })))
      .toBe('A IA está ativada neste livro por ana (leitura).');
    expect(aiBannerText(view({ policy: 'allowed', effective: 'allowed', shared: true, set_by_username: 'ana' })))
      .toBe('A IA está ativada neste livro por ana (leitura e escrita).');
  });
});

describe('AIShell banner + policy fetch', () => {
  it('fetches each book once per session and shows the banner', async () => {
    const api = new FakeAIApi().on('GET /api/vaults/v1/ai-policy', { status: 200, body: view({ policy: 'read', effective: 'read', shared: true, set_by_username: 'ana' }) });
    const s = new AIShell(fakeInbox().loader);
    await s.checkPolicy('v1', api.client);
    await s.checkPolicy('v1', api.client);
    expect(api.calls('GET /api/vaults/v1/ai-policy')).toHaveLength(1);
    expect(s.banner('v1')).toContain('(leitura)');
    // force (vault.updated fields: ai_policy) asks again
    await s.checkPolicy('v1', api.client, true);
    expect(api.calls('GET /api/vaults/v1/ai-policy')).toHaveLength(2);
  });

  it('dismissal lasts for the tab and a different policy shows it again', async () => {
    const s = new AIShell(fakeInbox().loader);
    s.setPolicy('v1', view({ policy: 'read', effective: 'read', shared: true, set_by_username: 'ana' }));
    s.dismiss('v1');
    expect(s.banner('v1')).toBeNull();
    // same tab, new shell instance (reload): still dismissed
    const again = new AIShell(fakeInbox().loader);
    again.setPolicy('v1', view({ policy: 'read', effective: 'read', shared: true, set_by_username: 'ana' }));
    expect(again.banner('v1')).toBeNull();
    s.setPolicy('v1', view({ policy: 'allowed', effective: 'allowed', shared: true, set_by_username: 'ana' }));
    expect(s.banner('v1')).toContain('leitura e escrita');
  });

  it('old servers (404) give no banner and are not asked again; offline is retried', async () => {
    const api = new FakeAIApi();
    const s = new AIShell(fakeInbox().loader);
    await s.checkPolicy('v1', api.client);
    await s.checkPolicy('v1', api.client);
    expect(api.calls('GET /api/vaults/v1/ai-policy')).toHaveLength(1);
    expect(s.banner('v1')).toBeNull();

    let n = 0;
    const offline = createClient('https://x.example', () => 't', { fetch: (async () => { n++; throw new TypeError('Failed to fetch'); }) as any });
    await s.checkPolicy('v2', offline);
    await s.checkPolicy('v2', offline);
    expect(n).toBe(2);
  });
});

describe('AIShell lazy loading (SPEC-AI §11)', () => {
  it('does not load the AI chunk until an ai.* event or a hinted account', () => {
    const { loader } = fakeInbox();
    const s = new AIShell(loader);
    s.boot(['acct-a']);
    s.onHello('acct-a');
    expect(loader).not.toHaveBeenCalled();
    expect(s.awake).toBe(false);
  });

  it('forwards feed events to the inbox, loading it once', async () => {
    const { loader, aiInbox } = fakeInbox();
    const s = new AIShell(loader);
    const ev = parseFeedEvent('ai.confirm', JSON.stringify({ confirmation_id: 'lcf_1', vault_id: 'v1', expires_at: '2030-01-01T00:00:00Z' }))!;
    s.onFeed('k', ev as any);
    s.onFeed('k', ev as any);
    await Promise.resolve();
    await Promise.resolve();
    expect(loader).toHaveBeenCalledTimes(1);
    expect(s.awake).toBe(true);
    expect(aiInbox.onFeed).toHaveBeenCalledTimes(2);
  });

  it('boot wakes only for accounts hinted to hold tokens', async () => {
    const { loader, aiInbox } = fakeInbox();
    const s = new AIShell(loader);
    setAIHint('acct-b', true);
    expect(JSON.parse(localStorage.getItem(AI_HINT_KEY)!)).toEqual(['acct-b']);
    s.boot(['acct-a', 'acct-b']);
    await new Promise((r) => setTimeout(r, 0));
    expect(aiInbox.loadPending).toHaveBeenCalledWith('acct-b');
    expect(aiInbox.loadPending).not.toHaveBeenCalledWith('acct-a');
    setAIHint('acct-b', false);
    expect(localStorage.getItem(AI_HINT_KEY)).toBeNull();
  });
});

describe('ai.* feed events', () => {
  it('the shell parser passes ai.* through with only vault_id checked', () => {
    expect(parseFeedEvent('ai.changeset', '{"vault_id":"v1","changeset_id":"c"}')).toMatchObject({ type: 'ai.changeset', vault_id: 'v1' });
    expect(parseFeedEvent('ai.confirm', '{"confirmation_id":"x"}')).toBeNull();
  });

  it('the inbox normalises ai.changeset', () => {
    const ev = normalizeAIEvent(parseFeedEvent('ai.changeset', JSON.stringify({
      vault_id: 'v1', changeset_id: 'cs1', origin: 'ai:mcp', user_id: 'u1', token_name: 'CC', ops: ['task.add', 3], notes: ['n1'], created_at: '2026-12-02T00:00:00Z',
    })));
    expect(ev).toEqual({
      type: 'ai.changeset', vault_id: 'v1', changeset_id: 'cs1', origin: 'ai:mcp', user_id: 'u1', token_name: 'CC',
      ops: ['task.add'], notes: ['n1'], reverts: undefined, created_at: '2026-12-02T00:00:00Z',
    });
  });

  it('the inbox normalises ai.confirm and drops malformed ones', () => {
    const ev = normalizeAIEvent(parseFeedEvent('ai.confirm', JSON.stringify({
      confirmation_id: 'lcf_1', vault_id: 'v1', token_name: 'CC', runtime: 'mcp', ops: ['task.delete'], notes: ['n1'],
      reasons: ['destructive', 'tainted'], adds_remote_urls: true, expires_at: '2026-12-02T00:02:00Z',
    })));
    expect(ev).toMatchObject({ type: 'ai.confirm', confirmation_id: 'lcf_1', reasons: ['destructive', 'tainted'], adds_remote_urls: true });
    expect(normalizeAIEvent(parseFeedEvent('ai.confirm', '{"vault_id":"v1"}'))).toBeNull();
    expect(normalizeAIEvent(parseFeedEvent('ai.changeset', '{"vault_id":"v1"}'))).toBeNull();
  });
});
