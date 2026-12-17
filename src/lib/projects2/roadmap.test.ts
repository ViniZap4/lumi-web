// Roadmap v2 (SPEC-NAVEGACAO-PROJETOS §2, N4): the model over `roadmap.read`
// shapes, the cursor fallback to the nearest shown ancestor (`cursorIn`),
// and what `h l H L` write.

import { describe, expect, it } from 'vitest';
import { ancestorsOf, dayOf, isoOf, roadmapModel, scaleOf, shiftChange, ticksOf } from './roadmap.ts';
import { cursorIn } from './nav/views.ts';
import type { Row } from './types.ts';

const row = (path: string, o: Partial<Row> = {}): Row => ({ path, key: path.toUpperCase(), title: path, type: 'task', status: 'todo', category: 'todo', rank: 'a', projects: ['P.md'], ...o });

const rows: Row[] = [
  row('epic', { type: 'epic', start: '2026-12-01', due: '2026-12-31' }),
  row('kid', { parent: 'epic', start: '2026-12-10', due: '2026-12-12', release: 'r1' }),
  row('lone', { due: '2026-11-20', category: 'done', release: 'r1' }),
  row('undated', { parent: 'kid' }),
];
const cycles = [{ path: 'c2', title: 'S2', start: '2026-12-14', end: '2026-12-27', status: 'planned' }, { path: 'c1', title: 'S1', start: '2026-11-30', end: '2026-12-13', status: 'active' }, { path: 'cx', title: 'no dates', status: 'planned' }];
const releases = [{ path: 'r2', title: 'v2', status: 'open' }, { path: 'r1', title: 'v1', due: '2027-01-10', status: 'open' }];

describe('roadmapModel', () => {
  const m = roadmapModel(rows, rows, cycles, releases, '2026-12-17');
  it('puts releases first (dated by due, undated last), then dated issues with children under their parent', () => {
    expect(m.bars.map((b) => b.id)).toEqual(['r1', 'r2', 'lone', 'epic', 'kid']);
    expect(m.bars.find((b) => b.id === 'kid')?.depth).toBe(1);
    expect(m.bars.find((b) => b.id === 'r2')?.start).toBeNull();
  });
  it('counts release progress over every issue of the project', () => {
    const r1 = m.bars[0];
    expect([r1.done, r1.total]).toEqual([1, 2]);
  });
  it('keeps dated cycles as bands in start order', () => {
    expect(m.bands.map((b) => b.path)).toEqual(['c1', 'c2']);
  });
  it('spans every bar, band and today', () => {
    expect([m.from, m.to]).toEqual(['2026-11-20', '2027-01-10']);
  });
  it('the filter applies to the bars: a filtered row is gone, its child moves up', () => {
    const f = roadmapModel(rows.filter((r) => r.path !== 'epic'), rows, cycles, releases, '2026-12-17');
    expect(f.bars.map((b) => b.id)).toEqual(['r1', 'r2', 'lone', 'kid']);
    expect(f.bars.find((b) => b.id === 'kid')?.depth).toBe(0);
  });
  it('survives a parent cycle in the data', () => {
    const loop = [row('a', { parent: 'b', due: '2026-12-01' }), row('b', { parent: 'a', due: '2026-12-02' })];
    expect(roadmapModel(loop, loop, [], [], '2026-12-17').bars.map((b) => b.id).sort()).toEqual(['a', 'b']);
  });
});

describe('the shared cursor on the Roadmap (§2, cursorIn)', () => {
  const m = roadmapModel(rows, rows, cycles, releases, '2026-12-17');
  const visible = m.bars.map((b) => b.id);
  it('an undated issue falls back to its nearest shown ancestor', () => {
    expect(ancestorsOf('undated', rows)).toEqual(['kid', 'epic']);
    expect(cursorIn('roadmap', 'undated', visible, ancestorsOf('undated', rows))).toBe('kid');
  });
  it('else the first bar', () => {
    expect(cursorIn('roadmap', 'nowhere', visible, ancestorsOf('nowhere', rows))).toBe('r1');
  });
});

describe('shiftChange (h l H L)', () => {
  const m = roadmapModel(rows, rows, cycles, releases, '2026-12-17');
  const bar = (id: string) => m.bars.find((b) => b.id === id)!;
  it('h / l move both dates of an issue', () => {
    expect(shiftChange(bar('epic'), 'both', 7)).toEqual({ start: '2026-12-08', due: '2027-01-07' });
  });
  it('an issue with one date keeps one date', () => {
    expect(shiftChange(bar('lone'), 'both', -1)).toEqual({ due: '2026-11-19' });
  });
  it('H / L move the end, never before the start', () => {
    expect(shiftChange(bar('kid'), 'end', 1)).toEqual({ due: '2026-12-13' });
    expect(shiftChange(bar('kid'), 'end', -7)).toEqual({ due: '2026-12-10' });
  });
  it('a release moves its due; an undated bar writes nothing', () => {
    expect(shiftChange(bar('r1'), 'both', 1)).toEqual({ due: '2027-01-11' });
    expect(shiftChange(bar('r2'), 'both', 1)).toEqual({});
  });
});

describe('scale and ticks', () => {
  it('pads to whole weeks from a Monday and labels every Monday', () => {
    const s = scaleOf({ from: '2026-12-01', to: '2026-12-31' }, 'weeks');
    expect(new Date(s.from * 86_400_000).getUTCDay()).toBe(1);
    const ts = ticksOf(s, 'weeks');
    expect(ts.every((k) => new Date(k.day * 86_400_000).getUTCDay() === 1)).toBe(true);
  });
  it('months start on the 1st', () => {
    const s = scaleOf({ from: '2026-12-10', to: '2027-02-03' }, 'months');
    expect(isoOf(s.from)).toBe('2026-11-01');
    expect(ticksOf(s, 'months').every((k) => k.dom === 1)).toBe(true);
  });
  it('rejects impossible dates', () => {
    expect(dayOf('2026-02-30')).toBeNull();
  });
});
