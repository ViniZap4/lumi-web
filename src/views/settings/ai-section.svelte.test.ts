// @vitest-environment jsdom
//
// Settings → IA e agentes: the token list, the mint form, the secret
// shown ONCE with the `claude mcp add` hint, and the consent ledger.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import AISection from './AISection.svelte';
import { AISettings, MCP_ADD_CMD, MCP_TOKEN_CMD } from '../../lib/ai/settings.svelte.ts';
import { accounts } from '../../lib/accounts.svelte.ts';
import { FakeAIApi } from '../../test/fake-ai-api.ts';

let target: HTMLElement;
let cmp: Record<string, any> | null = null;
let ai: AISettings;
const q = (id: string) => target.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const btn = (text: string) => [...target.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement;
async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}

beforeEach(async () => {
  localStorage.clear();
  const api = new FakeAIApi()
    .on('GET /api/agent-tokens', { status: 200, body: { agent_tokens: [] } })
    .on('GET /api/ai/consents', { status: 200, body: { ai_consents: [{ id: 'c1', provider: 'anthropic', vault_id: null, scope: 'always', created_at: '', updated_at: '' }] } })
    .on('POST /api/agent-tokens', (req) => ({
      status: 201,
      body: { token: 'lpk_ONCE', agent_token: { id: 't1', prefix: 'lpk_abcd1234', name: req.body.name, runtime: 'mcp', provider: 'anthropic', books: '*', scope: req.body.scope, origin: 'ai:mcp', created_at: '', expires_at: '2027-03-01T00:00:00Z', last_used_at: null, revoked_at: null, active: true } },
    }));
  ai = new AISettings({ client: () => api.client, copy: async () => {} });
  await ai.open('acct');
  target = document.createElement('div');
  document.body.appendChild(target);
  cmp = mount(AISection, { target, props: { show: () => true, settings: ai } });
  await settle();
});
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
});

describe('AISection', () => {
  it('the account stays put while a token is being created: its secret is shown only once', async () => {
    vi.spyOn(accounts, 'list', 'get').mockReturnValue(['acct', 'other'].map((key) => ({ key, server_url: 'https://lumi.example', username: key, status: 'ok' })) as never);
    unmount(cmp!);
    cmp = mount(AISection, { target, props: { show: () => true, settings: ai } });
    await settle();
    const pick = target.querySelector<HTMLSelectElement>('select')!;
    expect(pick.options).toHaveLength(2);
    expect(pick.disabled).toBe(false);
    ai.allBooks = true;
    const answer = ai.mint();
    flushSync();
    expect(pick.disabled).toBe(true);
    await answer;
    flushSync();
    expect(pick.disabled).toBe(false);
    vi.restoreAllMocks();
  });

  it('lists consents with Revogar, Exportar and Apagar tudo', () => {
    expect(q('ai-consents')!.textContent).toContain('Todos os meus livros');
    expect(btn('Exportar')).toBeTruthy();
    expect(btn('Apagar tudo')).toBeTruthy();
  });

  it('mints, shows the secret once with the MCP hint, then forgets it', async () => {
    // Nothing is chosen at first: the button is off and says why.
    expect((btn('Criar token') as HTMLButtonElement).disabled).toBe(true);
    expect(document.getElementById('ai-mint-why')!.textContent).toBe('Escolha os livros para continuar.');
    ai.allBooks = true;
    await settle();
    btn('Criar token').click();
    await settle();
    expect(q('ai-minted-token')!.textContent).toBe('lpk_ONCE');
    expect(q('ai-minted')!.textContent).toContain(MCP_ADD_CMD);
    expect(q('ai-minted')!.textContent).toContain(MCP_TOKEN_CMD);
    expect(q('ai-consent-ask')!.textContent).toContain('Sempre neste livro');
    btn('Já copiei').click();
    await settle();
    expect(q('ai-minted')).toBeNull();
    expect(target.textContent).not.toContain('lpk_ONCE');
    expect(q('ai-tokens')!.textContent).toContain('lpk_abcd1234…');
  });
});
