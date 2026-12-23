// Settings → IA e agentes (SPEC-AI §2.2, §5): token list/mint/revoke
// (the secret shown once), the consent prompt after a mint, and the
// consent ledger (revoke, erase all, export).

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AISettings } from './settings.svelte.ts';
import { AI_HINT_KEY } from '../ai-shell.svelte.ts';
import { FakeAIApi } from '../../test/fake-ai-api.ts';

const tok = (id: string, extra: Record<string, unknown> = {}): Record<string, any> => ({
  id, prefix: 'lpk_abcd1234', name: `T ${id}`, runtime: 'mcp', provider: 'anthropic', books: '*', scope: ['read'],
  origin: 'ai:mcp', created_at: '', expires_at: '2027-03-01T00:00:00Z', last_used_at: null, revoked_at: null, active: true, ...extra,
});
const consent = (id: string, vault_id: string | null) => ({ id, provider: 'anthropic', vault_id, scope: 'always', created_at: '', updated_at: '' });

let api: FakeAIApi;
let download: ReturnType<typeof vi.fn<(d: unknown) => void>>;
let copy: ReturnType<typeof vi.fn<(t: string) => Promise<void>>>;
let s: AISettings;

beforeEach(async () => {
  localStorage.clear();
  let tokens = [tok('t1')];
  let consents = [consent('c1', null), consent('c2', 'v1')];
  api = new FakeAIApi()
    .on('GET /api/agent-tokens', () => ({ status: 200, body: { agent_tokens: tokens } }))
    .on('GET /api/ai/consents', () => ({ status: 200, body: { ai_consents: consents } }))
    .on('POST /api/agent-tokens', (req) => {
      const t = tok('t2', { name: req.body.name, scope: req.body.scope, books: req.body.books });
      tokens = [t, ...tokens];
      return { status: 201, body: { token: 'lpk_SECRET', agent_token: t } };
    })
    .on('DELETE /api/agent-tokens/t1', () => {
      tokens = tokens.map((t) => (t.id === 't1' ? { ...t, active: false, revoked_at: 'now' } : t));
      return { status: 204 };
    })
    .on('PUT /api/ai/consents', (req) => {
      consents = [...consents, { ...consent(`c${consents.length + 1}`, req.body.vault_id), scope: req.body.scope }];
      return { status: 200, body: consents[consents.length - 1] };
    })
    .on('DELETE /api/ai/consents/c1', { status: 204 })
    .on('DELETE /api/ai/consents', () => ({ status: 200, body: { erased: consents.length } }))
    .on('GET /api/ai/consents/export', { status: 200, body: { ai_consents: [], agent_tokens: [] } });
  download = vi.fn<(d: unknown) => void>();
  copy = vi.fn(async (_t: string) => {});
  s = new AISettings({ client: () => api.client, download, copy });
  await s.open('acct');
});

describe('tokens', () => {
  it('another account: "all books" and "write" do not come along', async () => {
    s.allBooks = true;
    s.level = 'write';
    await s.open('other');
    expect([s.allBooks, s.selectedBooks, s.level]).toEqual([false, [], 'read']);
    expect(s.canMint).toBe(false);
  });

  it('a new token starts with no book and only reading, so its name alone creates nothing', async () => {
    expect([s.allBooks, s.selectedBooks, s.level]).toEqual([false, [], 'read']);
    expect(await s.mint()).toBe(false);
    expect(api.calls('POST /api/agent-tokens')).toHaveLength(0);
    s.toggleBook('v1');
    expect(await s.mint()).toBe(true);
    expect(api.calls('POST /api/agent-tokens')[0].body).toMatchObject({ books: ['v1'], scope: ['read'] });
    expect([s.allBooks, s.selectedBooks, s.level]).toEqual([false, [], 'read']); // and the next one too
  });

  it('lists tokens + consents and remembers the account holds tokens (boot hint)', () => {
    expect(s.tokens.map((t) => t.id)).toEqual(['t1']);
    expect(s.consents).toHaveLength(2);
    expect(JSON.parse(localStorage.getItem(AI_HINT_KEY)!)).toEqual(['acct']);
  });

  it('mints an mcp token with the chosen books, scope level and validity', async () => {
    s.name = 'CC no Mac';
    s.allBooks = false;
    s.toggleBook('v1');
    s.toggleBook('v2');
    s.level = 'destructive';
    s.days = 30;
    expect(await s.mint()).toBe(true);
    expect(api.calls('POST /api/agent-tokens')[0].body).toEqual({
      name: 'CC no Mac', runtime: 'mcp', books: ['v1', 'v2'], scope: ['read', 'write', 'destructive'], expires_in_days: 30,
    });
    expect(s.minted?.token).toBe('lpk_SECRET');
    expect(s.consentAsk).toEqual({ provider: 'anthropic', vaults: ['v1', 'v2'] });
  });

  it('the secret is copyable and forgotten on dismiss', async () => {
    s.allBooks = true;
    await s.mint();
    await s.copyToken();
    expect(copy).toHaveBeenCalledWith('lpk_SECRET');
    expect(s.copied).toBe(true);
    s.dismissMinted();
    expect(s.minted).toBeNull();
    expect(JSON.stringify(s.tokens)).not.toContain('lpk_SECRET');
  });

  it('cannot mint without a name or without books', () => {
    s.name = '  ';
    expect(s.canMint).toBe(false);
    s.name = 'x';
    s.allBooks = false;
    expect(s.canMint).toBe(false);
  });

  it('reports the 20-token limit', async () => {
    s.allBooks = true;
    api.on('POST /api/agent-tokens', { status: 409, body: { error: 'too_many_tokens' } });
    expect(await s.mint()).toBe(false);
    expect(s.mintError).toMatch(/20 tokens/);
  });

  it('revokes and clears the boot hint when no active token is left', async () => {
    await s.revoke('t1');
    expect(api.calls('DELETE /api/agent-tokens/t1')).toHaveLength(1);
    expect(s.tokens[0].active).toBe(false);
    expect(localStorage.getItem(AI_HINT_KEY)).toBeNull();
  });
});

describe('consent', () => {
  it('after a mint for all books, the answer is stored for every book (vault_id null)', async () => {
    s.allBooks = true;
    await s.mint();
    expect(s.consentAsk).toEqual({ provider: 'anthropic', vaults: [null] });
    await s.answerConsent('once');
    expect(api.calls('PUT /api/ai/consents')[0].body).toEqual({ provider: 'anthropic', vault_id: null, scope: 'once' });
    expect(s.consentAsk).toBeNull();
  });

  it('revokes one, exports, erases all', async () => {
    await s.revokeConsent('c1');
    expect(s.consents.map((c) => c.id)).toEqual(['c2']);
    await s.exportAll();
    expect(download).toHaveBeenCalledWith({ ai_consents: [], agent_tokens: [] });
    expect(await s.eraseAll()).toBe(2);
    expect(s.consents).toEqual([]);
  });
});

describe('servers without the AI layer', () => {
  it('show a notice instead of an error', async () => {
    const bare = new AISettings({ client: () => new FakeAIApi().client });
    await bare.open('acct');
    expect(bare.unavailable).toBe(true);
    expect(bare.error).toBeNull();
  });
});
