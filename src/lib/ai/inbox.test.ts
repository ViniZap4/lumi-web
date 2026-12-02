// AI inbox (SPEC-AI §6.3, §6.5, §7): the confirmation queue from the
// feed and from GET /api/ai/confirmations, the human decision through
// the session, expiry, and the owner-only "Desfazer alteração da IA".

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AIInbox, changeText } from './inbox.svelte.ts';
import { FakeAIApi } from '../../test/fake-ai-api.ts';
import type { AIConfirmEvent, AIChangesetEvent } from '../feed.ts';

const NOW = Date.parse('2026-12-02T12:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();

const confirmEv = (id: string, extra: Partial<AIConfirmEvent> = {}): AIConfirmEvent => ({
  type: 'ai.confirm', confirmation_id: id, vault_id: 'v1', token_name: 'Claude Code', runtime: 'mcp',
  ops: ['task.delete'], notes: ['n1'], reasons: ['destructive'], adds_remote_urls: false, expires_at: iso(NOW + 120_000), ...extra,
});
const csEv = (id: string, extra: Partial<AIChangesetEvent> = {}): AIChangesetEvent => ({
  type: 'ai.changeset', vault_id: 'v1', changeset_id: id, origin: 'ai:mcp', user_id: 'u-ana', token_name: 'Claude Code',
  ops: ['task.add'], notes: ['n1'], created_at: iso(NOW), ...extra,
});

let api: FakeAIApi;
let toast: ReturnType<typeof vi.fn<(text: string, ms: number, action: { label: string; run: () => void }) => void>>;
let undo: ReturnType<typeof vi.fn<(v: string, id: string) => Promise<boolean>>>;
let inbox: AIInbox;

beforeEach(() => {
  api = new FakeAIApi();
  toast = vi.fn<(text: string, ms: number, action: { label: string; run: () => void }) => void>();
  undo = vi.fn(async (_v: string, _id: string) => true);
  inbox = new AIInbox({
    client: (k) => (k === 'acct' ? api.client : null),
    userID: () => 'u-ana',
    noteTitle: (_v, id) => (id === 'n1' ? 'Compras' : id),
    bookName: () => 'Casa',
    toast,
    undo,
    now: () => NOW,
  });
});

describe('confirmation queue', () => {
  it('queues ai.confirm events, dedupes by id and ignores expired ones', () => {
    inbox.onFeed('acct', confirmEv('c1'));
    inbox.onFeed('acct', confirmEv('c2', { reasons: ['tainted'], adds_remote_urls: true }));
    inbox.onFeed('acct', confirmEv('c1'));
    inbox.onFeed('acct', confirmEv('old', { expires_at: iso(NOW - 1) }));
    expect(inbox.queue.map((q) => q.id)).toEqual(['c1', 'c2']);
    expect(inbox.current?.id).toBe('c1');
  });

  it('a new request reopens a tucked-away (Esc) dialog', () => {
    inbox.onFeed('acct', confirmEv('c1'));
    inbox.minimized = true;
    inbox.onFeed('acct', confirmEv('c2'));
    expect(inbox.minimized).toBe(false);
  });

  it('prune drops expired requests (they expire on the server too)', () => {
    inbox.onFeed('acct', confirmEv('c1', { expires_at: iso(NOW + 5_000) }));
    inbox.onFeed('acct', confirmEv('c2'));
    inbox.prune(NOW + 6_000);
    expect(inbox.queue.map((q) => q.id)).toEqual(['c2']);
  });

  it('loadPending reads GET /api/ai/confirmations with token names from the token list', async () => {
    inbox.onFeed('acct', confirmEv('gone'));
    api
      .on('GET /api/ai/confirmations', { status: 200, body: { confirmations: [
        { id: 'c9', vault_id: 'v1', token_id: 't1', run_id: 'r', reasons: ['destructive'], summary: { ops: ['card.delete'], notes: ['n1'], adds_remote_urls: false }, status: 'pending', created_at: iso(NOW), expires_at: iso(NOW + 60_000) },
      ] } })
      .on('GET /api/agent-tokens', { status: 200, body: { agent_tokens: [{ id: 't1', name: 'CC no Mac', runtime: 'mcp' }] } });
    await inbox.loadPending('acct');
    expect(inbox.queue).toHaveLength(1);
    expect(inbox.queue[0]).toMatchObject({ id: 'c9', token_name: 'CC no Mac', runtime: 'mcp', ops: ['card.delete'] });
  });

  it('loadPending tolerates servers without the AI layer', async () => {
    await inbox.loadPending('acct');
    expect(inbox.queue).toEqual([]);
  });
});

describe('approve / deny (session, client web)', () => {
  it('approve posts to /approve with the session token and leaves the queue', async () => {
    api.on('POST /api/ai/confirmations/c1/approve', { status: 200, body: { id: 'c1', status: 'approved' } });
    inbox.onFeed('acct', confirmEv('c1'));
    inbox.onFeed('acct', confirmEv('c2'));
    expect(await inbox.decide('c1', true)).toBe(true);
    const [req] = api.calls('POST /api/ai/confirmations/c1/approve');
    expect(req.token).toBe('sess-tok');
    expect(api.calls('POST /api/ai/confirmations/c1/deny')).toHaveLength(0);
    expect(inbox.queue.map((q) => q.id)).toEqual(['c2']);
  });

  it('deny posts to /deny', async () => {
    api.on('POST /api/ai/confirmations/c1/deny', { status: 200, body: { id: 'c1', status: 'denied' } });
    inbox.onFeed('acct', confirmEv('c1'));
    expect(await inbox.decide('c1', false)).toBe(true);
    expect(api.calls('POST /api/ai/confirmations/c1/deny')).toHaveLength(1);
    expect(inbox.queue).toEqual([]);
  });

  it('an expired or already decided request shows an error and stays until closed', async () => {
    inbox.onFeed('acct', confirmEv('c1'));
    expect(await inbox.decide('c1', true)).toBe(false); // 404 from the fake
    expect(inbox.current?.error).toBe('Este pedido expirou ou já foi decidido.');
    inbox.remove('c1');
    expect(inbox.queue).toEqual([]);
  });

  it('a request already decided elsewhere is reported, not silently approved', async () => {
    api.on('POST /api/ai/confirmations/c1/approve', { status: 200, body: { id: 'c1', status: 'denied' } });
    inbox.onFeed('acct', confirmEv('c1'));
    expect(await inbox.decide('c1', true)).toBe(false);
    expect(inbox.current?.error).toBe('Este pedido já foi recusado.');
  });
});

describe('AI activity + "Desfazer alteração da IA"', () => {
  it('the token owner gets a toast whose action reverts the changeset', async () => {
    inbox.onFeed('acct', csEv('cs1'));
    expect(toast).toHaveBeenCalledTimes(1);
    const [text, , action] = toast.mock.calls[0];
    expect(text).toBe('Alteração da IA em Compras');
    expect(action.label).toBe('Desfazer alteração da IA');
    action.run();
    await Promise.resolve();
    expect(undo).toHaveBeenCalledWith('v1', 'cs1');
    await Promise.resolve();
    expect(inbox.activity[0].undone).toBe(true);
  });

  it('other members see the activity but get no toast and cannot undo', async () => {
    inbox.onFeed('acct', csEv('cs2', { user_id: 'u-bia' }));
    expect(toast).not.toHaveBeenCalled();
    expect(inbox.activity[0]).toMatchObject({ changeset_id: 'cs2', mine: false });
    expect(await inbox.undo('cs2')).toBe(false);
    expect(undo).not.toHaveBeenCalled();
  });

  it('a revert event marks the original undone, without a toast', () => {
    inbox.onFeed('acct', csEv('cs1'));
    toast.mockClear();
    inbox.onFeed('acct', csEv('cs1r', { reverts: 'cs1', origin: 'ai:mcp:revert' }));
    expect(toast).not.toHaveBeenCalled();
    expect(inbox.activity.find((a) => a.changeset_id === 'cs1')?.undone).toBe(true);
  });

  it('toast copy names several notes by count', () => {
    expect(changeText({ vault_id: 'v1', notes: ['a', 'b'] }, { noteTitle: (_v, id) => id, bookName: () => 'Casa' })).toBe('Alteração da IA em 2 notas');
  });
});
