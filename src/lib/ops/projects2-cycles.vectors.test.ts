// cycle.summary and cycle.report (registry 1.13.0) against the Go planners:
// the cases of lumi-spec vectors/projects2/ops.json, run through the TS port
// (runMulti), plus the named restricted-folder cases (hidden issues never
// count; a hidden cycle is no row). Skips without spec/.

import { describe, expect, it } from 'vitest';
import { runMulti } from './run.ts';
import { cyclePoints, cycleLess, encodeCycleCursor, naturalLess, reportOf, summarize, type CycleIn, type PointRow } from './projects2-cycles.ts';

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const sub = import.meta.glob('/spec/vectors/projects2/ops.json', { eager: true, import: 'default' }) as Record<string, J>;
const umb = import.meta.glob('../../../../spec/vectors/projects2/ops.json', { eager: true, import: 'default' }) as Record<string, J>;
const doc = (Object.values(sub)[0] ?? Object.values(umb)[0]) as J | undefined;
const cases = ((doc?.cases ?? []) as J[]).filter((c) => c.op === 'cycle.summary' || c.op === 'cycle.report');

function book(c: J): Record<string, J> {
  if (c.base !== 'fixture') return c.notes ?? {};
  const out: Record<string, J> = { ...doc!.fixture };
  for (const k of c.remove ?? []) delete out[k];
  return { ...out, ...(c.notes ?? {}) };
}

describe.skipIf(!doc)('cycle.summary / cycle.report vectors (lumi-spec vectors/projects2/ops.json)', () => {
  it('has the 1.13.0 cases', () => expect(cases.length).toBeGreaterThanOrEqual(20));
  for (const c of cases) {
    it(c.name, () => {
      const r = runMulti(c.op, { notes: book(c) as Record<string, { text: string }> }, c.args, c.ctx);
      if (c.expect.error) {
        expect(r.ok, c.name).toBe(false);
        if (!r.ok) {
          expect(r.error.code).toBe(c.expect.error.code);
          if (c.expect.error.details) expect(r.error.details).toMatchObject(c.expect.error.details);
        }
        return;
      }
      if (!r.ok) throw r.error;
      expect(r.out.steps).toEqual([]);
      expect(JSON.parse(JSON.stringify(r.out.result))).toEqual(c.expect.result);
    });
  }
});

describe('cycle points (named security and ordering tests)', () => {
  const cyc = (path: string, o: Partial<CycleIn> = {}): CycleIn => ({ path, title: '', aliases: [], start: '', end: '', status: 'planned', goal: '', capacity: null, ...o });
  const row = (o: Partial<PointRow>): PointRow => ({ cycle: '', carried: [], category: 'todo', est: 1, closedAt: '', assignee: '', ...o });

  it('TestCycleSummary_HiddenIssuesNeverCount: only the rows handed over count', () => {
    const cs = [cyc('C/S1.md', { start: '2026-12-01', end: '2026-12-07' })];
    const visible = [row({ cycle: 'C/S1.md', est: 2 })];
    const { all, maxPoints } = summarize(cs, visible);
    expect(all[0].row.planned).toBe(2);
    expect(maxPoints).toBe(2);
  });

  it('TestCycleSummary_HiddenCycleAbsent: a reference to a cycle not handed over counts nowhere', () => {
    const accs = cyclePoints([cyc('C/S1.md')], [row({ cycle: 'C/Hidden.md', carried: ['C/Hidden.md'], est: 5 })]);
    expect([...accs.keys()]).toEqual(['C/S1.md']);
    expect(accs.get('C/S1.md')!.planned).toBe(0);
  });

  it('carried counts in the plan of the closed cycle, once, and not as done', () => {
    const cs = [cyc('C/S1.md', { status: 'closed', start: '2026-12-01', end: '2026-12-07' }), cyc('C/S2.md', { status: 'active' })];
    const accs = cyclePoints(cs, [row({ cycle: 'C/S2.md', carried: ['C/S1.md', 'C/S2.md'], est: 3 })]);
    expect(accs.get('C/S1.md')).toMatchObject({ planned: 3, done: 0, carriedOut: 1, issues: 0 });
    expect(accs.get('C/S2.md')).toMatchObject({ planned: 3, carriedOut: 0, issues: 1 });
  });

  it('a late close is not velocity on a closed cycle', () => {
    const c = cyc('C/S1.md', { status: 'closed', start: '2026-12-01', end: '2026-12-07' });
    const r = reportOf(c, [row({ cycle: 'C/S1.md', category: 'done', closedAt: '2026-12-09', est: 2 })], '2026-12-10');
    expect(r.points).toMatchObject({ planned: 2, done: 0 });
    expect(r.burndown.at(-1)).toEqual({ date: '2026-12-07', ideal: 0, remaining: 2 });
  });

  it('natural order and the cursor key', () => {
    expect(naturalLess('S9', 'S10')).toBe(true);
    expect(naturalLess('S010', 'S9')).toBe(false);
    expect(cycleLess({ s: '', n: 'A', p: 'a' }, { s: '2026-01-01', n: 'Z', p: 'z' })).toBe(false);
    expect(encodeCycleCursor({ s: '', n: '<a>', p: 'x' })).not.toMatch(/[+/=]/);
  });
});
