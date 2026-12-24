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
let clients: Record<string, FakeAIApi>;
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
  clients = { a: api(), b: api() };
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

const mine = (id: string) => ({ ...token, id, name: id });
function minting(): Promise<boolean> {
  clients.a!.on('POST /api/agent-tokens', async () => {
    await new Promise<void>((r) => (go = r));
    return { status: 201, body: { token: 'lpk_OF_A', agent_token: mine('new') } };
  });
  ai.allBooks = true;
  return ai.mint();
}

it('a token created on one account never shows its secret, its row or its consent question under the next', async () => {
  const answer = minting();
  await ai.open('b');
  go();
  expect(await answer).toBe(false);
  expect([ai.minted, ai.consentAsk, ai.mintError, ai.minting]).toEqual([null, null, null, false]);
  expect(ai.tokens.map((t) => t.id)).toEqual(['t1']);
});

it('a token refused after the switch: the next account shows no error', async () => {
  clients.a!.on('POST /api/agent-tokens', async () => (await new Promise<void>((r) => (go = r)), { status: 409, body: { error: 'too_many_tokens' } }));
  ai.allBooks = true;
  const answer = ai.mint();
  await ai.open('b');
  go();
  await answer;
  expect(ai.mintError).toBeNull();
});

it('lists that come after the switch are not shown, and the next account keeps loading its own', async () => {
  let first!: () => void;
  let second!: () => void;
  clients.a!.on('GET /api/agent-tokens', async () => (await new Promise<void>((r) => (first = r)), { status: 200, body: { agent_tokens: [mine('of-a')] } }));
  clients.b!.on('GET /api/agent-tokens', async () => (await new Promise<void>((r) => (second = r)), { status: 200, body: { agent_tokens: [mine('of-b')] } }));
  const a = ai.open('a');
  const b = ai.open('b');
  first();
  await a;
  expect([ai.tokens, ai.loading]).toEqual([[], true]);
  second();
  await b;
  expect([ai.tokens.map((t) => t.id), ai.loading]).toEqual([['of-b'], false]);
});

it('the consent goes to the account that created the token, whatever account is selected when it is answered', async () => {
  const answer = minting();
  go();
  expect(await answer).toBe(true);
  for (const c of Object.values(clients)) c.on('PUT /api/ai/consents', { status: 200, body: consent });
  ai.accountKey = 'b';
  await ai.answerConsent('always');
  expect(clients.a!.calls('PUT /api/ai/consents')).toHaveLength(1);
  expect(clients.b!.calls('PUT /api/ai/consents')).toHaveLength(0);
});

it('a switch closes the question: nothing is recorded for the next account', async () => {
  const answer = minting();
  go();
  await answer;
  await ai.open('b');
  await ai.answerConsent('always');
  for (const c of Object.values(clients)) expect(c.calls('PUT /api/ai/consents')).toHaveLength(0);
});

it('consents read after the switch do not replace the list of the next account', async () => {
  const answer = minting();
  go();
  await answer;
  clients.a!.on('PUT /api/ai/consents', async () => (await new Promise<void>((r) => (go = r)), { status: 200, body: consent }));
  clients.a!.on('GET /api/ai/consents', { status: 200, body: { ai_consents: [] } });
  const recorded = ai.answerConsent('always');
  await ai.open('b');
  go();
  await recorded;
  expect(ai.consents).toHaveLength(1);
});
