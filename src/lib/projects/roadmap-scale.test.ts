import { describe, expect, it } from 'vitest';
import { addDaysISO, bands, colorCSS, dayOf, dragChange, isoOf, items, makeScale, ticks, withChange, type RoadItem } from './roadmap-scale.ts';
import type { Roadmap } from './api.ts';

const rm: Roadmap = {
  project: 'p/project.md',
  today: '2026-12-03',
  from: '2026-11-23',
  to: '2026-12-31',
  sprints: [
    { path: 'p/sprints/S48.md', name: 'S48', start: '2026-11-23', end: '2026-11-29', status: 'closed', total_est: 5, done_est: 5 },
    { path: 'p/sprints/S49.md', name: 'S49', start: '2026-11-30', end: '2026-12-06', status: 'active', current: true, total_est: 8, done_est: 0 },
    { path: 'p/sprints/x.md', total_est: 0, done_est: 0 },
  ],
  milestones: [{ path: 'p/milestones/Beta.md', title: 'Beta', due: '2026-12-01', state: 'atrasado', percent: 60, issues: 2, done: 1, est: 5, done_est: 3, tasks: 0, tasks_done: 0 }],
  epics: [
    { path: 'p/epicos/Auth.md', title: 'Auth', start: '2026-11-23', target: '2026-12-06', state: 'aberto', percent: 60, color: '4', issues: 2, done: 1, est: 5, done_est: 3 },
    { path: 'p/epicos/Only.md', title: 'Only', target: '2026-12-10', state: 'aberto', percent: 0, issues: 0, done: 0, est: 0, done_est: 0 },
  ],
};

describe('roadmap scale', () => {
  it('converts ISO dates to day numbers and back', () => {
    expect(dayOf('1970-01-02')).toBe(1);
    expect(isoOf(dayOf('2026-12-03')!)).toBe('2026-12-03');
    expect(dayOf('2026-02-30')).toBeNull();
    expect(dayOf('x')).toBeNull();
    expect(addDaysISO('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('weeks: starts on a Monday, pads, and maps dates to x', () => {
    const s = makeScale(rm.from, rm.to, rm.today, 'weeks');
    expect(new Date(s.from * 86400000).getUTCDay()).toBe(1);
    expect(s.from).toBeLessThanOrEqual(dayOf('2026-11-23')! - 7);
    expect(s.to).toBeGreaterThanOrEqual(dayOf('2026-12-31')!);
    expect(s.x(s.from)).toBe(0);
    expect(s.x(s.from + 3)).toBe(3 * s.pxPerDay);
    expect(s.dayAt(s.x(s.from + 5) + 1)).toBe(s.from + 5);
    expect(s.width).toBe((s.to - s.from + 1) * s.pxPerDay);
    const t = ticks(s);
    expect(t.length).toBeGreaterThan(4);
    for (const k of t) expect(new Date(k.day * 86400000).getUTCDay()).toBe(1);
  });

  it('months: starts on the 1st of the previous month, narrower days', () => {
    const w = makeScale(rm.from, rm.to, rm.today, 'weeks');
    const m = makeScale(rm.from, rm.to, rm.today, 'months');
    expect(isoOf(m.from)).toBe('2026-10-01');
    expect(isoOf(m.to)).toBe('2027-01-31');
    expect(m.pxPerDay).toBeLessThan(w.pxPerDay);
    expect(ticks(m).map((t) => t.label)).toEqual(['out', 'nov', 'dez', 'jan 2027']);
  });

  it('always includes today', () => {
    const s = makeScale('2027-03-01', '2027-04-01', '2026-12-03', 'weeks');
    expect(s.from).toBeLessThanOrEqual(dayOf('2026-12-03')!);
  });

  it('builds bands (dated only) and rows', () => {
    expect(bands(rm).map((b) => [b.name, b.current, b.closed])).toEqual([
      ['S48', false, true],
      ['S49', true, false],
    ]);
    const its = items(rm);
    expect(its.map((i) => i.kind)).toEqual(['milestone', 'epic', 'epic']);
    // An epic with only a target is a one-day bar on it.
    expect(its[2].start).toBe(its[2].end);
  });
});

describe('roadmap drags', () => {
  const [ms, ep, only] = items(rm) as [RoadItem, RoadItem, RoadItem];
  it('moves a milestone due', () => {
    expect(dragChange(ms, 'move', 3)).toEqual({ due: '2026-12-04' });
    expect(dragChange(ms, 'move', 0)).toEqual({});
    expect(withChange(ms, { due: '2026-12-04' }).start).toBe(dayOf('2026-12-04'));
  });
  it('moves an epic (both dates) or one edge, never crossing', () => {
    expect(dragChange(ep, 'move', -2)).toEqual({ start: '2026-11-21', target: '2026-12-04' });
    expect(dragChange(ep, 'start', 2)).toEqual({ start: '2026-11-25' });
    expect(dragChange(ep, 'end', 7)).toEqual({ target: '2026-12-13' });
    expect(dragChange(ep, 'start', 100)).toEqual({ start: '2026-12-06' });
    expect(dragChange(ep, 'end', -100)).toEqual({ target: '2026-11-23' });
  });
  it('an epic with only a target keeps writing only the target', () => {
    expect(dragChange(only, 'move', 1)).toEqual({ target: '2026-12-11' });
  });
  it('maps colours safely', () => {
    expect(colorCSS('4')).toBe('var(--canvas-4)');
    expect(colorCSS('#a0b0c0')).toBe('#a0b0c0');
    expect(colorCSS('danger')).toBe('var(--color-error)');
    expect(colorCSS('red; background: url(x)')).toBe('var(--accent)');
    expect(colorCSS(undefined)).toBe('var(--accent)');
  });
});
