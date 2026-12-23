// @vitest-environment jsdom
//
// Settings → IA with two accounts: a question, or an answer that comes late,
// never counts for the account opened meanwhile.

import { beforeEach, expect, it } from 'vitest';
import { FakeAIApi } from '../../test/fake-ai-api.ts';
import { AISettings } from './settings.svelte.ts';

const token = { id: 't1', prefix: 'lpk_a', name: 'A', runtime: 'mcp', provider: 'anthropic', books: '*', scope: ['read'], origin: 'ai:mcp', created_at: '', expires_at: '2027-03-01T00:00:00Z', last_used_at: null, revoked_at: null, active: true };
const consent = { id: 'c1', provider: 'anthropic', vault_id: null, scope: 'always', created_at: '', updated_at: '' };
let go: () => void;
let ai: AISettings;
const hints = () => JSON.stringify(Object.entries(localStorage).sort());

beforeEach(async () => {
  localStorage.clear();
  const held = new Promise<void>((r) => (go = r));
  const late = async () => (await held, { status: 200, body: { erased: 1 } });
  const api = () => new FakeAIApi()
    .on('GET /api/agent-tokens', { status: 200, body: { agent_tokens: [token] } })
    .on('GET /api/ai/consents', { status: 200, body: { ai_consents: [consent] } })
    .on('DELETE /api/agent-tokens/t1', late)
    .on('DELETE /api/ai/consents/c1', late)
    .on('DELETE /api/ai/consents', late);
  const clients: Record<string, FakeAIApi> = { a: api(), b: api() };
  ai = new AISettings({ client: (k) => clients[k]!.client });
  await ai.open('a');
});

it('an open question does not move to the next account', async () => {
  ai.confirmErase = true;
  ai.confirmRevoke = 't1';
  await ai.open('b');
  expect([ai.confirmErase, ai.confirmRevoke]).toEqual([false, null]);
});

it.each([['revoke', () => ai.revoke('t1')], ['revokeConsent', () => ai.revokeConsent('c1')], ['eraseAll', () => ai.eraseAll()]] as const)('%s answered after the switch: the other account keeps its list, its hint and its question', async (_n, run) => {
  const answer = run();
  await ai.open('b');
  const before = hints();
  ai.confirmErase = true;
  ai.confirmRevoke = 't1';
  go();
  await answer;
  expect(ai.tokens.map((t) => t.active)).toEqual([true]);
  expect(ai.consents).toHaveLength(1);
  expect(hints()).toBe(before);
  expect([ai.confirmErase, ai.confirmRevoke, ai.sending]).toEqual([true, 't1', false]);
});
