import { afterEach, describe, expect, it, vi } from 'vitest';
import { projectPane, reporter, type ProjectPaneState } from './pane-state.ts';
import { navKey, setProjectState } from './history.ts';
import { NavHistory } from '../../nav/history.ts';

afterEach(() => vi.useRealTimers());

describe('the project view reports its state', () => {
  it('coalesces reports, and a flush sends the latest at once', () => {
    vi.useFakeTimers();
    const sent: ProjectPaneState[] = [];
    const r = reporter((s) => sent.push(s));
    r.schedule({ filter: 'a' });
    r.schedule({ filter: 'ab', cursor: 'LUMI-7' });
    expect(sent).toEqual([]);
    r.flush();
    expect(sent).toEqual([{ filter: 'ab', cursor: 'LUMI-7' }]);
    vi.advanceTimersByTime(500);
    expect(sent).toHaveLength(1); // the timer was dropped
    r.flush();
    expect(sent).toHaveLength(1); // nothing new to send
  });

  it('opening an issue right after a move: the entry keeps the new cursor (no stale cursor on Ctrl-o)', () => {
    vi.useFakeTimers();
    const h = new NavHistory<{ note: string }>();
    h.push({ key: navKey('v', 'p', null, 'list', true), title: 'p', data: { note: 'p' } });
    const r = reporter((s) => setProjectState(h, 'p', s));
    r.schedule({ cursor: 'LUMI-1' });
    vi.advanceTimersByTime(200);
    r.schedule({ cursor: 'LUMI-2' }); // j, then Enter within the debounce
    r.flush(); // openPath flushes before it navigates
    h.push({ key: navKey('v', 'i', null, null, false), title: 'i', data: { note: 'i' } });
    vi.advanceTimersByTime(500);
    expect(h.back().moved).toBe(true);
    expect(h.current?.cursor).toEqual({ cursor: 'LUMI-2' });
  });

  it('a late report never lands on the next entry', () => {
    const h = new NavHistory<{ note: string }>();
    h.push({ key: 'i', title: 'i', data: { note: 'i' } });
    expect(setProjectState(h, 'p', { cursor: 'x' })).toBe(false);
    expect(h.current?.cursor).toBeUndefined();
  });
});

describe('the restore stash', () => {
  it('is taken once, by the note it was made for', () => {
    projectPane.stash('p', { cursor: 'LUMI-1' }, 1000);
    expect(projectPane.take('q', 1001)).toBeNull();
    expect(projectPane.take('p', 1002)).toEqual({ cursor: 'LUMI-1' });
    expect(projectPane.take('p', 1003)).toBeNull();
  });
  it('a restore without project state clears it (a v1 sheet, a note)', () => {
    projectPane.stash('p', { cursor: 'LUMI-1' }, 1000);
    projectPane.stash('p', null, 1001);
    expect(projectPane.take('p', 1002)).toBeNull();
  });
  it('expires when no view takes it, so a later fresh open starts clean', () => {
    projectPane.stash('p', { cursor: 'LUMI-1' }, 1000);
    expect(projectPane.take('p', 1000 + 60_000)).toBeNull();
  });
});
