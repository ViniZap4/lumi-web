// spec/vectors/nav/history.cases.json (SPEC-NAVEGACAO §1): the web gates
// every case. Skips without spec/.
import { describe, expect, it } from 'vitest';
import { NavHistory } from './history.ts';

interface Op {
  op: string;
  title?: string;
  mode?: string;
  scroll?: number;
  into?: string;
  pane?: string;
  panes?: Record<string, string>;
}
interface Case {
  id: string;
  ops: Op[];
  expect: { current?: string; back?: number; forward?: number; titles?: string[]; scroll?: number; mode?: string; length?: number; first?: string; edge?: string; notice?: string; pane?: string; other_pane_current?: string };
}

const a = import.meta.glob('/spec/vectors/nav/history.cases.json', { eager: true, import: 'default' });
const b = import.meta.glob('../../../../spec/vectors/nav/history.cases.json', { eager: true, import: 'default' });
const doc = (Object.values(a)[0] ?? Object.values(b)[0]) as { limit: number; cases: Case[] } | undefined;

function run(c: Case, limit: number) {
  const panes: Record<string, NavHistory> = { main: new NavHistory(limit) };
  let cur = 'main';
  const stale = new Set<string>();
  let notice: string | null = null;
  let edge: string | null = null;
  for (const o of c.ops) {
    const h = panes[cur];
    switch (o.op) {
      case 'push':
        h.push({ key: o.title!, title: o.title!, mode: o.mode ?? null, scroll: o.scroll ?? null });
        break;
      case 'set_mode':
        h.setMode(o.mode!);
        break;
      case 'back':
      case 'forward': {
        const r = o.op === 'back' ? h.back((e) => stale.has(e.title)) : h.forward((e) => stale.has(e.title));
        if (r.skipped) notice = 'stale';
        if (!r.moved && r.edge) edge = r.edge;
        break;
      }
      case 'mark_stale':
        stale.add(o.title!);
        break;
      case 'split':
        panes[o.into!] = h.copyForSplit();
        break;
      case 'in':
        cur = o.pane!;
        break;
      case 'restore_layout':
        for (const [p, t] of Object.entries(o.panes!)) {
          panes[p] = new NavHistory(limit);
          panes[p].push({ key: t, title: t });
        }
        break;
    }
  }
  return { panes, cur, notice, edge };
}

describe.skipIf(!doc)('nav history vectors (web, enforced)', () => {
  for (const c of doc?.cases ?? []) {
    it(c.id, () => {
      const { panes, cur, notice, edge } = run(c, doc!.limit);
      const h = panes[cur];
      const e = c.expect;
      if (e.current !== undefined) expect(h.current?.title).toBe(e.current);
      if (e.back !== undefined) expect(h.index).toBe(e.back);
      if (e.forward !== undefined) expect(h.length - 1 - h.index).toBe(e.forward);
      if (e.titles) expect(h.entries.map((x) => x.title)).toEqual(e.titles);
      if (e.scroll !== undefined) expect(h.current?.scroll).toBe(e.scroll);
      if (e.mode !== undefined) expect(h.current?.mode).toBe(e.mode);
      if (e.length !== undefined) expect(h.length).toBe(e.length);
      if (e.first !== undefined) expect(h.entries[0].title).toBe(e.first);
      if (e.edge !== undefined) expect(edge).toBe(e.edge);
      if (e.notice !== undefined) expect(notice).toBe(e.notice);
      if (e.pane !== undefined) expect(cur).toBe(e.pane);
      if (e.other_pane_current !== undefined) {
        const other = Object.keys(panes).find((k) => k !== cur)!;
        expect(panes[other].current?.title).toBe(e.other_pane_current);
      }
    });
  }
});

describe('NavHistory', () => {
  it('persists and revives', () => {
    const h = new NavHistory();
    h.push({ key: 'a', title: 'A' });
    h.push({ key: 'b', title: 'B' });
    const r = NavHistory.from(JSON.parse(JSON.stringify(h)));
    expect(r?.current?.title).toBe('B');
    expect(NavHistory.from({ entries: [{}], index: 0 })).toBeNull();
  });
  it('prunes dead targets', () => {
    const h = new NavHistory();
    for (const t of ['a', 'b', 'c']) h.push({ key: t, title: t });
    h.prune((e) => e.key !== 'b');
    expect(h.entries.map((e) => e.key)).toEqual(['a', 'c']);
    expect(h.current?.key).toBe('c');
  });
});
