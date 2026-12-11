import { describe, expect, it } from 'vitest';
import { buildTimeline, wallClock } from './panel-timeline.ts';
import type { IssueStatus } from './ops/core.ts';

const FLOW = [
  { id: 'todo', name: 'A fazer', category: 'todo', step: 1 },
  { id: 'doing', name: 'Fazendo', category: 'active', step: 2, to: ['review'] },
  { id: 'review', name: 'Revisão', category: 'active', step: 3, to: ['done', 'doing'] },
  { id: 'done', name: 'Feito', category: 'done', step: 4 },
] as unknown as IssueStatus[];

describe('buildTimeline (SPEC-QUADRO-VIVO §11)', () => {
  it('reads the wall clock of an RFC 3339 instant', () => {
    expect(wallClock('2026-12-08T14:03:12-03:00')).toBe('2026-12-08 14:03');
    expect(wallClock('nope')).toBe('');
  });
  it('puts undated hops first, the dated last hop among the threads, and marks returns', () => {
    const trail = { path: 'todo doing review doing', visits: 'doing:2 review:1 todo:1', returns: 1, at: '2026-12-08T10:00:00-03:00' };
    const tl = buildTimeline(FLOW, trail, [{ root: 'c1', at: '2026-12-07 21:02' }, { root: 'c2', at: '2026-12-08 11:00' }]);
    expect(tl.before).toBe(0);
    expect(tl.items.map((x) => (x.kind === 'hop' ? `${x.first ? '*' : ''}${x.ret ? '↺' : ''}${x.to}` : x.root))).toEqual(['*todo', 'doing', 'review', 'c1', '↺doing', 'c2']);
  });
  it('folds the hops past the kept stops and has no first stop then', () => {
    const tl = buildTimeline(FLOW, { path: 'doing review', visits: 'todo:1 doing:2 review:2', returns: 1 }, []);
    expect(tl.before).toBe(3);
    expect(tl.items.every((x) => x.kind === 'hop' && !x.first)).toBe(true);
  });
  it('is only the threads without a trail', () => {
    expect(buildTimeline(FLOW, undefined, [{ root: 'c1' }]).items).toEqual([{ kind: 'thread', root: 'c1', at: '' }]);
  });
});
