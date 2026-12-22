// @vitest-environment jsdom
//
// The part that shows a refused comment is its own chunk: when it cannot be
// loaded (offline, a deploy in between), the whole text its author wrote still
// shows, with the reason.
import { expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

const load = vi.hoisted(() => vi.fn(() => { throw new Error('Failed to fetch dynamically imported module'); }));
vi.mock('./WaitingComment.svelte', load);
vi.mock('../../lib/api.ts', async (orig) => ({ ...(await orig<object>()), ops: vi.fn(async () => ({ results: [{ ok: true, result: { threads: [] } }] })) }));

import ConversationSheet from './ConversationSheet.svelte';
import { addPending } from '../../lib/conv-local.ts';

it('a refused comment shows its text without its part', async () => {
  addPending(null, 'v1', 'n1', { key: 'k', op: 'comment.add', args: { body: 'escrito\nem duas linhas' }, at: 1, error: 'Não.' });
  const root = document.body.appendChild(document.createElement('div'));
  const cmp = mount(ConversationSheet, { target: root, props: { vaultID: 'v1', noteID: 'n1', body: '# Nota', me: 'ana', readOnly: false, scope: null, tz: 'UTC', max: 400, onclose: () => {} } });
  await vi.waitFor(() => expect(load).toHaveBeenCalled());
  await tick();
  flushSync();
  expect(root.querySelector('[data-testid="conv-refused"]')).toBeNull();
  const row = root.querySelector('.cs-row.pending')!;
  expect(row.textContent).toContain('escrito\nem duas linhas');
  expect(row.textContent).toContain('Não.');
  expect(row.querySelector('.ex')!.classList).toContain('full'); // not cut to one line
  void unmount(cmp);
});
