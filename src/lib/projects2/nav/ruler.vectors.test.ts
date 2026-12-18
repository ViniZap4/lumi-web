// SPEC-NAVEGACAO-PROJETOS §6 conformance (N3): spec/vectors/projnav
// ruler.json, picker.json and jump.json (numbers, number, name, cmdline)
// through the port in ruler.ts. Mirrors go/projnav TestRuler / TestPicker /
// TestJump. Skips without spec/.

import { describe, expect, it } from 'vitest';
import { activeIndex, buckets, cycleNumber, defaultIndex, groupSize, labelsForWidth, matches, nameOf, nearest, order, parseCommand, pickerCursor, pickerRows, positions, resolveName, resolveNumber, rulerWindow, stepCycle, ticks, type Cycle } from './ruler.ts';

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const pick = (n: string): J | undefined => {
  const a = import.meta.glob('/spec/vectors/projnav/*.json', { eager: true, import: 'default' }) as Record<string, J>;
  const b = import.meta.glob('../../../../../spec/vectors/projnav/*.json', { eager: true, import: 'default' }) as Record<string, J>;
  const all = Object.keys(a).length ? a : b;
  return Object.entries(all).find(([k]) => k.endsWith('/' + n + '.json'))?.[1];
};
const ruler = pick('ruler');
const picker = pick('picker');
const jump = pick('jump');
const nameAt = (cs: Cycle[], i: number): string | null => (i >= 0 ? nameOf(cs[i]) : null);

describe.skipIf(!ruler)('projnav ruler.json', () => {
  const f = ruler!;
  it('labels', () => {
    for (const c of f.labels) if (c.px != null) expect(labelsForWidth(c.px), String(c.px)).toBe(c.expect);
  });
  it('window', () => {
    for (const c of f.window) expect(rulerWindow(c.n, c.viewed, c.labels), c.name).toEqual(c.expect ?? null);
  });
  it('positions', () => {
    for (const c of f.positions) {
      const xs = positions(c.n, c.labels, c.centre);
      c.at.forEach((k: number, i: number) => expect(Math.abs(xs[k] - c.expect[i]), `${c.name} x[${k}]`).toBeLessThanOrEqual(0.01));
      expect(xs[xs.length - 1]).toBeLessThan(100);
      expect(xs[0]).toBeGreaterThan(0);
    }
  });
  it('ticks, order, default, active', () => {
    for (const c of f.ticks) {
      const ord = order(c.cycles ?? f.cycles);
      expect(ord.map(nameOf), c.name).toEqual(c.expect.order);
      if (c.expect.ticks) expect(JSON.parse(JSON.stringify(ticks(ord))), c.name).toEqual(c.expect.ticks);
      expect(nameAt(ord, defaultIndex(ord)), c.name).toBe(c.expect.default);
      expect(nameAt(ord, activeIndex(ord)), c.name).toBe(c.expect.active);
    }
  });
  it('group and buckets', () => {
    for (const c of f.group) expect(groupSize(c.n, c.labels, c.track, c.min_pitch), c.name).toBe(c.expect);
    const ord = order(f.cycles);
    const ts = ticks(ord);
    for (const c of f.buckets) {
      const w = rulerWindow(ord.length, resolveName(ord, c.viewed), c.labels)!;
      expect(buckets(ts, w.first, w.last, c.m), c.name).toEqual(c.expect);
    }
  });
  it('step', () => {
    for (const c of f.step) expect(stepCycle(c.n, c.viewed, c.by), c.name).toEqual(c.expect);
  });
});

describe.skipIf(!picker)('projnav picker.json', () => {
  const f = picker ?? ({} as J);
  // Collected even when skipped (CI has no spec/): never touch the vectors at collection time.
  const ord = picker ? order(f.cycles) : [];
  const by = new Map(ord.map((c) => [nameOf(c), c]));
  it('match', () => {
    for (const c of f.match) expect(matches(by.get(c.cycle)!, c.query), `${c.cycle} ${c.query}`).toBe(c.expect);
  });
  it('rows and cursor', () => {
    for (const c of f.rows) {
      const rows = pickerRows(ord, c.query ?? '', c.viewed ?? '');
      expect(rows, c.name).toEqual(c.expect);
      expect(pickerCursor(rows, c.query ?? '', c.viewed ?? ''), c.name).toBe(c.cursor);
    }
  });
});

describe.skipIf(!jump)('projnav jump.json (numbers, names, command line)', () => {
  const f = jump!;
  it('numbers', () => {
    for (const c of f.numbers) expect(cycleNumber(c.name), c.name).toBe(c.expect ?? null);
  });
  it('number', () => {
    for (const c of f.number) {
      const cs = c.cycles ?? f.cycles;
      const r = resolveNumber(cs, c.n);
      expect('index' in r ? nameOf(cs[r.index]) : null, c.name).toBe(c.expect.cycle ?? null);
      expect('error' in r ? r.error : null, c.name).toEqual(c.expect.error ?? null);
    }
  });
  it('name', () => {
    for (const c of f.name) expect(nameAt(f.cycles, resolveName(f.cycles, c.query)), c.query).toBe(c.expect ?? null);
  });
  it('cmdline', () => {
    for (const c of f.cmdline) expect(parseCommand(c.line), c.line).toEqual(c.expect ?? null);
  });
});

describe('nearest', () => {
  it('snaps to the closest x', () => {
    expect(nearest([10, 20, 30], 14)).toBe(0);
    expect(nearest([10, 20, 30], 16)).toBe(1);
    expect(nearest([10, 20, 30], 99)).toBe(2);
    expect(nearest([], 5)).toBe(-1);
  });
});
