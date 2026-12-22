// @vitest-environment jsdom
//
// A paged `cycle.close` (SPEC-NAVEGACAO-PROJETOS §6.2.1: above 500 issues the
// client loops `next`) is ONE gesture: its changesets join one journal entry
// and `u` reverts them newest first; a failure keeps what is still applied.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ write: vi.fn(), revert: vi.fn() }));
vi.mock('./p2api.ts', async (orig) => ({ ...(await orig<object>()), write: api.write }));
vi.mock('../api.ts', async (orig) => ({ ...(await orig<object>()), revertChangeset: api.revert }));
vi.mock('./issue-index.ts', async (orig) => ({ ...(await orig<object>()), syncIssueIndex: vi.fn(async () => []), cachedRows: vi.fn(async () => null) }));

import { offline } from '../offline.svelte.ts';
import { noteQueued } from './pending.ts';
import { ApiError } from '../types.ts';
import { toasts } from '../toasts.svelte.ts';
import { ProjectsStore2 } from './store.svelte.ts';

let n = 0;
beforeEach(() => {
  n = 0;
  api.write.mockReset().mockImplementation(async () => ({ changeset: `cs${++n}`, results: [{ ok: true, result: {} }] }));
  api.revert.mockReset().mockResolvedValue({ results: [{ ok: true }] });
});

const close = (s: ProjectsStore2, group: string, after?: string) =>
  s.mutate({ calls: [{ op: 'cycle.close', args: { cycle: 'C/S1.md', carry: 'next', ...(after ? { after } : {}) } }], label: 'S1 encerrado', group });

describe('journal groups', () => {
  it('TestCycleClose_PagedIsOneUndo: three pages, one u reverts all newest first', async () => {
    const s = new ProjectsStore2('v', 'P.md', 'me');
    await close(s, 'g1');
    await close(s, 'g1', 'k1');
    await close(s, 'g1', 'k2');
    await s.undo();
    expect(api.revert.mock.calls.map((c) => c[1])).toEqual(['cs3', 'cs2', 'cs1']);
    api.revert.mockClear();
    await s.undo();
    expect(api.revert).not.toHaveBeenCalled();
  });
  it('another group or an ungrouped write starts its own entry', async () => {
    const s = new ProjectsStore2('v', 'P.md', 'me');
    await close(s, 'g1');
    await close(s, 'g2');
    await s.undo();
    expect(api.revert.mock.calls.map((c) => c[1])).toEqual(['cs2']);
  });
  it('a failed revert keeps the pages still applied for the next u', async () => {
    const s = new ProjectsStore2('v', 'P.md', 'me');
    await close(s, 'g1');
    await close(s, 'g1', 'k1');
    await close(s, 'g1', 'k2');
    api.revert.mockImplementation(async (_v: string, cs: string) => (cs === 'cs2' ? { results: [{ ok: false, error: { message_pt: 'x' } }] } : { results: [{ ok: true }] }));
    await s.undo();
    api.revert.mockReset().mockResolvedValue({ results: [{ ok: true }] });
    await s.undo();
    expect(api.revert.mock.calls.map((c) => c[1])).toEqual(['cs2', 'cs1']);
  });

  const part = { partial: true, results: [{ ok: true }, { ok: false, error: { code: 'stale_address', message_pt: 'A nota mudou.' } }] };
  const undoneToasts = () => toasts.list.filter((x) => x.text.startsWith('Desfeito: '));
  it('a revert that worked in part is not shown as undone, nor run again', async () => {
    toasts.clear();
    const s = new ProjectsStore2('v', 'P.md', 'me');
    await s.mutate({ calls: [{ op: 'issue.set', args: {} }], label: 'Concluída' });
    api.revert.mockResolvedValue(part);
    await s.undo();
    expect(undoneToasts()).toEqual([]);
    expect(toasts.list.at(-1)!.text).toBe('Desfeito só em parte: 1 de 2 notas voltaram. A nota mudou.');
    api.write.mockClear();
    await s.redo();
    expect(api.write).not.toHaveBeenCalled();
    // The server takes one revert of a changeset: `u` does not ask again.
    api.revert.mockClear();
    await s.undo();
    expect(api.revert).not.toHaveBeenCalled();
  });
  it('a page that went back in part stops there: the older ones wait for the next u', async () => {
    toasts.clear();
    const s = new ProjectsStore2('v', 'P.md', 'me');
    await close(s, 'g1');
    await close(s, 'g1', 'k1');
    await close(s, 'g1', 'k2');
    api.revert.mockResolvedValueOnce({ results: [{ ok: true }] }).mockResolvedValueOnce(part);
    await s.undo();
    expect(undoneToasts()).toEqual([]);
    api.revert.mockClear();
    await s.undo();
    expect(api.revert.mock.calls.map((c) => c[1])).toEqual(['cs1']);
    // The gesture did not come back whole: it does not run again.
    expect(undoneToasts()).toEqual([]);
    api.write.mockClear();
    await s.redo();
    expect(api.write).not.toHaveBeenCalled();
  });
  it('too many operations: says when, and it can still be undone', async () => {
    toasts.clear();
    const s = new ProjectsStore2('v', 'P.md', 'me');
    await close(s, 'g1');
    api.revert.mockRejectedValueOnce(Object.assign(new ApiError(429, { error: 'rate_limited' } as never), { retryAfter: 50 }));
    await s.undo();
    expect(toasts.list.at(-1)!.text).toBe('Muitas operações seguidas. Tente de novo em 50 segundos.');
    toasts.list.at(-1)!.action!.run();
    await vi.waitFor(() => expect(undoneToasts()).toHaveLength(1));
    expect(api.revert.mock.calls.map((c) => c[1])).toEqual(['cs1', 'cs1']);
  });

  // The server puts the old value of a property back without looking at the
  // one there now: a revert behind a newer write would lose that write.
  const set = (s: ProjectsStore2, status: string) => s.mutate({ calls: [{ op: 'issue.set', args: { issue: 'I.md', set: { status } } }], label: status });
  const NEWER = 'Algo foi alterado depois desta mudança. A tecla u desfaz primeiro o mais recente.';
  const limited = (retryAfter: number) => Object.assign(new ApiError(429, { error: 'rate_limited' } as never), { retryAfter });
  const reverted = () => api.revert.mock.calls.map((c) => c[1]);
  it('two status changes on one issue: the older "Desfazer" undoes nothing, and u goes newest first', async () => {
    toasts.clear();
    const s = new ProjectsStore2('v', 'P.md', 'me');
    await set(s, 'B');
    api.revert.mockRejectedValueOnce(limited(50));
    await s.undo();
    const old = toasts.list.at(-1)!.action!;
    await set(s, 'C');
    api.revert.mockClear();
    old.run();
    await vi.waitFor(() => expect(toasts.list.at(-1)!.text).toBe(NEWER));
    expect(api.revert).not.toHaveBeenCalled();
    await s.undo();
    await s.undo();
    expect(reverted()).toEqual(['cs2', 'cs1']);
  });
  it('the toast of the write itself follows the same rule', async () => {
    toasts.clear();
    const s = new ProjectsStore2('v', 'P.md', 'me');
    await set(s, 'B');
    const old = toasts.list.at(-1)!.action!;
    await set(s, 'C');
    old.run();
    await vi.waitFor(() => expect(toasts.list.at(-1)!.text).toBe(NEWER));
    expect(api.revert).not.toHaveBeenCalled();
  });
  it('a write during the pause, answered or not: the revert is not sent after it', async () => {
    vi.useFakeTimers();
    try {
      for (const answered of [true, false]) {
        toasts.clear();
        n = 0;
        const s = new ProjectsStore2('v', 'P.md', 'me');
        await set(s, 'B');
        api.revert.mockClear();
        api.revert.mockRejectedValueOnce(limited(4));
        const u = s.undo();
        await vi.advanceTimersByTimeAsync(1000);
        let answer = (): void => {};
        if (!answered) api.write.mockImplementationOnce(() => new Promise((r) => (answer = () => r({ changeset: `cs${++n}`, results: [{ ok: true, result: {} }] }))));
        const w = set(s, 'C');
        await vi.advanceTimersByTimeAsync(3000);
        await u;
        expect(reverted()).toEqual(['cs1']);
        expect(toasts.list.map((x) => x.text)).toContain(NEWER);
        expect(undoneToasts()).toEqual([]);
        answer();
        await w;
        await s.undo();
        await s.undo();
        expect(reverted()).toEqual(['cs1', 'cs2', 'cs1']);
      }
    } finally {
      vi.useRealTimers();
    }
  });
  it('a write between two pages of an undo: the older page waits', async () => {
    const s = new ProjectsStore2('v', 'P.md', 'me');
    await close(s, 'g1');
    await close(s, 'g1', 'k1');
    api.revert.mockImplementationOnce(async () => (await close(s, 'g1', 'k2'), { results: [{ ok: true }] }));
    await s.undo();
    expect(reverted()).toEqual(['cs2']);
    await s.undo();
    await s.undo();
    expect(reverted()).toEqual(['cs2', 'cs3', 'cs1']);
  });
  it('u u: one after the other, the second does not pass the first', async () => {
    const s = new ProjectsStore2('v', 'P.md', 'me');
    await set(s, 'B');
    await set(s, 'C');
    let back = (): void => {};
    api.revert.mockImplementationOnce(() => new Promise((r) => (back = () => r({ results: [{ ok: true }] }))));
    const both = [s.undo(), s.undo()];
    await vi.waitFor(() => expect(reverted()).toEqual(['cs2']));
    await new Promise((r) => setTimeout(r, 0));
    expect(reverted()).toEqual(['cs2']);
    back();
    await Promise.all(both);
    expect(reverted()).toEqual(['cs2', 'cs1']);
  });
  it('u right after a write that was not answered yet undoes that write', async () => {
    const s = new ProjectsStore2('v', 'P.md', 'me');
    await set(s, 'B');
    const w = set(s, 'C');
    await s.undo();
    await w;
    expect(reverted()).toEqual(['cs2']);
  });

  /** Two pages undone, ready to run again over three. */
  async function undone(): Promise<ProjectsStore2> {
    const s = new ProjectsStore2('v', 'P.md', 'me');
    await close(s, 'g1');
    await close(s, 'g1', 'k1');
    await s.undo();
    api.revert.mockClear();
    api.write.mockClear();
    return s;
  }
  const page = (next?: string) => ({ changeset: `cs${++n}`, results: [{ ok: true, result: next ? { next } : {} }] });
  it('a page that fails while running it again: u reverts the pages that did apply', async () => {
    const s = await undone();
    api.write.mockImplementationOnce(async () => page('k1')).mockImplementationOnce(async () => page('k2')).mockRejectedValueOnce(new Error('sem rede'));
    await s.redo();
    expect(toasts.list.at(-1)!.text).toBe('sem rede');
    await s.undo();
    expect(api.revert.mock.calls.map((c) => c[1])).toEqual(['cs4', 'cs3']);
    // Undone whole again: it can run again from the start.
    api.write.mockClear();
    await s.redo();
    expect(api.write).toHaveBeenCalledTimes(1);
  });
  it('the first page fails: nothing applied, it can run again and there is nothing to undo', async () => {
    const s = await undone();
    api.write.mockRejectedValueOnce(new Error('sem rede'));
    await s.redo();
    await s.undo();
    expect(api.revert).not.toHaveBeenCalled();
    await s.redo();
    expect(api.write).toHaveBeenCalledTimes(2);
  });
  it('the book passes to another account between two pages: the rest does not go as that one, and u knows what applied', async () => {
    let holder = 'a|ana';
    const scope = vi.spyOn(offline, 'scopeForVault').mockImplementation(() => (void offline.queued, holder));
    const s = await undone();
    api.write.mockImplementationOnce(async () => ((holder = 'b|bia'), noteQueued(), page('k1')));
    await s.redo();
    expect(api.write).toHaveBeenCalledTimes(1);
    expect(toasts.list.at(-1)!.tone).toBe('warn');
    holder = 'a|ana';
    noteQueued();
    await s.undo();
    expect(api.revert.mock.calls.map((c) => c[1])).toEqual(['cs3']);
    scope.mockRestore();
  });
});
