// The projects v2 vectors (lumi-spec vectors/projects2, SPEC-PROJECTS-V2
// §10) against the TS port: rank, refs, query, capture, tree, registry.
// Mirrors go/ops/projects2_vectors_test.go. Writes (ops.json, migrate,
// concurrency) are executor-planned and not ported. Skips without spec/.

import { describe, expect, it } from 'vitest';
import { PlanCtx, type IssueStatus, type IssueType } from './core.ts';
import { compareKeys, rankBetween, rankRespace, rerankPlan, sortRankRows, validRank, type RankRow } from './rank.ts';
import { newIssueRegistry, parseCaptureLabels, parseQuery, registryInUse, resolveRefInBook, validateIssueLabels, validateIssueStatuses, validateIssueTypes } from './projects2.ts';
import { runMulti } from './run.ts';
import { apply } from './edits.ts';

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const names = ['rank', 'refs', 'query', 'capture', 'tree', 'registry'] as const; // + refpaths when present
const sub = import.meta.glob('/spec/vectors/projects2/*.json', { eager: true, import: 'default' }) as Record<string, J>;
const umb = import.meta.glob('../../../../spec/vectors/projects2/*.json', { eager: true, import: 'default' }) as Record<string, J>;
const all = Object.keys(sub).length ? sub : umb;
const get = (n: string): J | undefined => Object.entries(all).find(([k]) => k.endsWith('/' + n + '.json'))?.[1];
const have = names.every((n) => get(n));

const cfg = (prefix = 'LUMI') => ({ model: 2, prefix });

describe.skipIf(!have)('projects2 vectors (lumi-spec vectors/projects2)', () => {
  const D = (n: string): J => get(n) ?? {};

  it('rank', () => {
    const d = D('rank');
    for (const c of d.valid ?? []) expect(validRank(c.rank), c.rank).toBe(c.expect);
    for (const c of d.between ?? []) expect(rankBetween(c.a, c.b, c.key), c.name).toBe(c.expect);
    for (const g of d.growth ?? []) {
      let a = g.lo;
      let b = g.hi;
      let final = '';
      let longest = 0;
      for (let i = 0; i < g.inserts; i++) {
        const x = rankBetween(a, b, 'k' + i);
        expect(x, g.name).not.toBeNull();
        final = x!;
        longest = Math.max(longest, final.length);
        if (g.pattern === 'after') a = final;
        else if (g.pattern === 'before') b = final;
        else if (i % 2 === 0) a = final;
        else b = final;
      }
      expect({ final, longest }, g.name).toEqual({ final: g.final, longest: g.longest });
      expect(longest).toBeLessThanOrEqual(g.max_len);
    }
    for (const c of d.respace ?? []) expect(rankRespace(c.count, c.lo, c.hi), c.name).toEqual(c.expect);
    for (const c of d.keys ?? []) expect(compareKeys(c.a, c.b), `${c.a} ${c.b}`).toBe(c.expect);
    for (const c of d.order ?? []) expect(sortRankRows([...(c.rows as RankRow[])]).map((r) => r.path), c.name).toEqual(c.expect);
    for (const c of d.rerank ?? []) expect(rerankPlan(c.rows, c.start, c.limit), c.name).toEqual(c.expect);
  });

  it('refs', () => {
    const d = D('refs');
    const ctx = new PlanCtx({ projects: { model: 2 } });
    for (const c of d.cases) expect(resolveRefInBook(c.kind, c.from, c.ref, d.notes, ctx), c.name).toEqual(c.expect);
  });

  it('query parse and match', () => {
    const d = D('query');
    for (const c of d.parse) expect(parseQuery(c.query), c.name).toEqual(c.expect);
    for (const c of d.match) {
      const r = runMulti('issue.list', { notes: d.notes }, { query: c.query, limit: 1000 }, { today: d.today, me: d.me, projects: cfg() });
      if (!r.ok) throw r.error;
      expect(((r.out.result as J).rows as J[]).map((x) => x.key), c.name).toEqual(c.expect);
    }
  });

  it('capture', () => {
    for (const c of D('capture').cases) expect(parseCaptureLabels(c.line, c.types, c.labels_registry), c.name).toEqual(c.expect);
  });

  it('tree', () => {
    const d = D('tree');
    for (const c of d.cases) {
      const r = runMulti('issue.list', { notes: c.notes }, { query: c.query, tree: true, limit: 1000 }, { today: d.today, me: 'vinizap', projects: cfg() });
      if (!r.ok) throw r.error;
      const got = ((r.out.result as J).rows as J[]).map((x) => {
        const row: J = { key: x.key, depth: x.depth };
        for (const k of ['ghost', 'broken_parent', 'broken', 'rollup']) if (x[k] !== undefined && x[k] !== false) row[k] = x[k];
        return row;
      });
      expect(got, c.name).toEqual(c.expect);
    }
  });

  it('registry', () => {
    const d = D('registry');
    for (const c of d.statuses) expect(validateIssueStatuses(c.list) === '', c.name).toBe(c.expect);
    for (const c of d.labels ?? []) expect(validateIssueLabels(c.list) === '', c.name).toBe(c.expect);
    for (const c of d.types) expect(validateIssueTypes(c.list) === '', c.name).toBe(c.expect);
    for (const c of d.reads) {
      const r = newIssueRegistry(c.statuses as IssueStatus[], c.types as IssueType[]);
      expect('reg' in r, c.name).toBe(true);
      if (!('reg' in r)) continue;
      const got: J = {};
      if (c.kind === 'status') {
        const x = r.reg.category(c.value);
        got.category = x.cat;
        got.known = x.known;
        const s = r.reg.status(c.value);
        if (s) got.id = s.id;
      } else {
        const x = r.reg.level(c.value);
        got.level = x.level;
        got.known = x.known;
        const t = r.reg.type(c.value);
        if (t) got.id = t.id;
      }
      expect(got, c.name).toEqual(c.expect);
    }
    for (const c of d.in_use) expect(registryInUse(c.values, c.removed), c.name).toEqual(c.expect);
  });

  it.skipIf(!get('refpaths'))('refpaths (parse, migrate, rename; Option A)', () => {
    const d = D('refpaths');
    const ctx = new PlanCtx({ projects: { model: 2 } });
    for (const c of d.parse) {
      for (const r of [...(c.refs ?? []), ...(c.ref ? [c.ref] : [])]) {
        const got = resolveRefInBook(c.kind, c.from, r, d.fixture, ctx);
        expect({ state: got.state, path: got.path ?? '' }, `${c.name} (${r})`).toEqual({ state: c.expect.state, path: c.expect.path ?? '' });
      }
    }
    for (const c of [...d.migrate, ...d.rename]) {
      const notes = c.notes_replace ?? (c.base === 'fixture' ? { ...d.fixture, ...(c.notes ?? {}) } : c.notes);
      for (const k of c.remove ?? []) delete notes[k];
      const args = c.dry_run ? { ...c.args, dry_run: true } : c.args;
      const r = runMulti(c.op, { notes, paths: c.paths }, args, c.ctx);
      if (c.expect.error) {
        expect(r.ok, c.name).toBe(false);
        if (!r.ok) expect(r.error.code, c.name).toBe(c.expect.error.code);
        continue;
      }
      if (!r.ok) throw new Error(`${c.name}: ${r.error.message}`);
      expect(JSON.parse(JSON.stringify(r.out.steps)), c.name).toEqual(c.expect.steps ?? []);
      expect(JSON.parse(JSON.stringify(r.out.result ?? null)), c.name).toEqual(c.expect.result ?? null);
      const outs = c.expect.outputs ?? (c.expect.output != null ? { [r.out.steps[0].note]: c.expect.output } : {});
      for (const [p, want] of Object.entries(outs)) {
        const s = r.out.steps.find((x) => x.note === p || x.move_to === p)!;
        const src = notes[s.note].text;
        expect(apply(src, s.edits), `${c.name} ${p}`).toBe(want);
      }
    }
  });
});
