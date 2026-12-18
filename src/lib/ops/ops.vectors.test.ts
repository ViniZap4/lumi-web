// The lumi-ops/1 conformance runner (SPEC-OPS §8.3) over the shared
// vectors in lumi-spec `ops/vectors` (the spec/ submodule, or the
// umbrella's spec/ when this repo sits inside it). Concurrency pairs
// merge through two real Yjs docs with clientIDs 1 (A) and 2 (B).
//
// CI checks out web-client alone, without spec/: the suite then skips,
// and its describe body must not touch the missing files.

import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { runMulti, runOp, plannerNames, isMulti } from './run.ts';
import { apply, normalize, type Edit } from './edits.ts';
import type { Ctx } from './core.ts';
import type { NoteIn, Output } from './plan.ts';
import type { RunResult } from './run-core.ts';

interface VecFile {
  family: string;
  vectors: Vector[];
}
interface Vector {
  name: string;
  kind?: string;
  op?: string;
  args?: unknown;
  ctx?: Ctx | null;
  tags?: string[];
  input?: string;
  /** concurrency pair over a multi op: the path of the note `input` is. */
  note?: string;
  notes?: Record<string, NoteIn>;
  paths?: string[];
  a?: { op: string; args: unknown };
  b?: { op: string; args: unknown };
  expect: Record<string, unknown>;
}

const fromSubmodule = import.meta.glob('/spec/ops/vectors/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const fromUmbrella = import.meta.glob('../../../../spec/ops/vectors/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const pick = Object.keys(fromSubmodule).length ? fromSubmodule : fromUmbrella;
const files = Object.entries(pick)
  .filter(([p]) => !p.endsWith('.schema.json'))
  .map(([, f]) => f as VecFile);

/** JSON-equal (Go runner: marshal, unmarshal, DeepEqual). */
function json(v: unknown): unknown {
  return v === undefined ? null : JSON.parse(JSON.stringify(v));
}

function applyWire(text: string, edits: readonly Edit[]): string {
  return apply(text, normalize(text, edits));
}

/** Applies edits right to left in one transaction (a live client). */
function applyY(doc: Y.Doc, edits: readonly Edit[]): void {
  const t = doc.getText('content');
  doc.transact(() => {
    for (const e of [...edits].sort((x, y) => y.from - x.from)) {
      if (e.to > e.from) t.delete(e.from, e.to - e.from);
      if (e.insert) t.insert(e.from, e.insert);
    }
  });
}

function mergeY(input: string, a: readonly Edit[], b: readonly Edit[]): string {
  const base = new Y.Doc();
  base.clientID = 99;
  base.getText('content').insert(0, input);
  const seed = Y.encodeStateAsUpdate(base);
  const da = new Y.Doc();
  da.clientID = 1;
  const db = new Y.Doc();
  db.clientID = 2;
  Y.applyUpdate(da, seed);
  Y.applyUpdate(db, seed);
  applyY(da, a);
  applyY(db, b);
  Y.applyUpdate(da, Y.encodeStateAsUpdate(db));
  Y.applyUpdate(db, Y.encodeStateAsUpdate(da));
  const ta = da.getText('content').toString();
  expect(db.getText('content').toString()).toBe(ta);
  return ta;
}

function runSingle(v: Vector): void {
  const r = runOp(v.op!, v.input ?? '', v.args, v.ctx ?? {});
  const want = v.expect.error as { code: string; has_fresh?: boolean } | undefined;
  if (want) {
    expect(r.ok, 'want an error').toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe(want.code);
    if (want.has_fresh) expect(r.error.details?.fresh, 'details.fresh').toBeDefined();
    return;
  }
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  const out = r.out;
  expect(json(out.edits), 'edits').toEqual(v.expect.edits);
  expect(json(out.inverse), 'inverse').toEqual(v.expect.inverse);
  if ('result' in v.expect) expect(json(out.result), 'result').toEqual(json(v.expect.result));
  if ('meta' in v.expect) {
    expect(json(out.meta), 'meta').toEqual(json(v.expect.meta));
    expect(json(out.meta_inverse), 'meta_inverse').toEqual(json(v.expect.meta_inverse));
  } else expect(out.meta, 'unexpected meta').toBeUndefined();
  const got = applyWire(v.input ?? '', out.edits);
  expect(got, 'output').toBe(v.expect.output);
  expect(applyWire(got, out.inverse), 'inverse restores the input').toBe(v.input ?? '');
}

function runMultiVector(v: Vector): void {
  const r = runMulti(v.op!, { notes: v.notes, paths: v.paths }, v.args, v.ctx ?? {});
  const want = v.expect.error as { code: string; has_fresh?: boolean } | undefined;
  if (want) {
    expect(r.ok, 'want an error').toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe(want.code);
    if (want.has_fresh) expect(r.error.details?.fresh, 'details.fresh').toBeDefined();
    return;
  }
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  expect(json(r.out.steps), 'steps').toEqual(v.expect.steps);
  expect(json(r.out.result), 'result').toEqual(json(v.expect.result));
  const outs = v.expect.outputs as Record<string, string>;
  const texts: Record<string, string> = {};
  for (const [p, n] of Object.entries(v.notes ?? {})) texts[p] = n.text;
  let lastInsert = -1;
  let firstDelete = r.out.steps.length;
  r.out.steps.forEach((s, i) => {
    const cur = s.create ? '' : (texts[s.note] ?? '');
    const next = applyWire(cur, s.edits);
    expect(applyWire(next, s.inverse), `step ${i} inverse`).toBe(cur);
    // note.move: the file is renamed; its text continues at the new path.
    let key = s.note;
    if (s.move_to) {
      delete texts[s.note];
      key = s.move_to;
    }
    texts[key] = next;
    expect(next, `step ${i} (${key}) output`).toBe(outs[key]);
    const ins = s.edits.some((e) => e.insert !== '');
    const del = s.edits.some((e) => e.to > e.from && e.insert === '');
    if (ins) lastInsert = i;
    if (del && !ins && i < firstDelete) firstDelete = i;
  });
  expect(firstDelete, 'insert before delete').toBeGreaterThanOrEqual(lastInsert);
}

/** Go's ops.RunOnNote: a single-note op runs on text; a multi-note op
 *  runs over notes and yields the edits of its step on note. */
function runOnNote(name: string, text: string, args: unknown, ctx: Ctx, notes: Record<string, NoteIn> | undefined, note: string | undefined): RunResult<Output> {
  if (!isMulti(name)) return runOp(name, text, args, ctx);
  const n = note !== undefined ? notes?.[note] : undefined;
  if (!n || n.text !== text) throw new Error(`concurrency pair: notes[${JSON.stringify(note)}] must hold the input`);
  const r = runMulti(name, { notes }, args, ctx);
  if (!r.ok) return r;
  const out: Output = { edits: [], inverse: [], result: r.out.result };
  for (const s of r.out.steps) {
    if (s.note === note && !s.create) {
      out.edits = s.edits;
      out.inverse = s.inverse;
    }
  }
  return { ok: true, out };
}

function runConcurrent(v: Vector): void {
  const ctx = v.ctx ?? {};
  const oa = runOnNote(v.a!.op, v.input!, v.a!.args, ctx, v.notes, v.note);
  const ob = runOnNote(v.b!.op, v.input!, v.b!.args, ctx, v.notes, v.note);
  if (!oa.ok) throw new Error(`a: ${oa.error.message}`);
  if (!ob.ok) throw new Error(`b: ${ob.error.message}`);
  expect(json(oa.out.edits), 'a_edits').toEqual(v.expect.a_edits);
  expect(json(ob.out.edits), 'b_edits').toEqual(v.expect.b_edits);
  const merged = mergeY(v.input!, oa.out.edits, ob.out.edits);
  expect(merged, 'merged').toBe(v.expect.merged);
  const check = v.expect.check as Record<string, unknown>;
  if (check.board) {
    const r = runOp('board.read', merged, null, { kind: 'board' });
    if (!r.ok) throw r.error;
    const lanes = (r.out.result as { lanes: { title: string; cards: { text: string }[] }[] }).lanes.map((l) => ({ title: l.title, cards: l.cards.map((c) => c.text) }));
    expect(lanes, 'check.board').toEqual(check.board);
  } else if (check.canvas) {
    const r = runOp('canvas.read', merged, null, { kind: 'canvas' });
    if (!r.ok) throw new Error(`merged canvas does not parse: ${r.error.message}`);
    const res = r.out.result as { nodes: { id: string }[]; edges: { id: string }[] };
    const ids = (xs: { id: string }[]) => xs.map((x) => x.id).sort();
    expect({ nodes: ids(res.nodes), edges: ids(res.edges) }, 'check.canvas').toEqual(check.canvas);
  } else if (check.tasks) {
    const r = runOp('note.outline', merged, null, {});
    if (!r.ok) throw r.error;
    const tasks = (r.out.result as { tasks: { text: string; checked: boolean }[] }).tasks.map((t) => ({ text: t.text, checked: t.checked }));
    expect(tasks, 'check.tasks').toEqual(check.tasks);
  } else throw new Error('vector has no structural check');
}

const p2ops = (Object.values(import.meta.glob('/spec/vectors/projects2/ops.json', { eager: true, import: 'default' }))[0] ??
  Object.values(import.meta.glob('../../../../spec/vectors/projects2/ops.json', { eager: true, import: 'default' }))[0]) as { cases: { op: string }[] } | undefined;

describe.skipIf(!files.length)('lumi-ops/1 vectors (lumi-spec ops/vectors)', () => {
  const all: { family: string; v: Vector }[] = [];
  for (const f of files) for (const v of f.vectors) all.push({ family: f.family, v });

  for (const { family, v } of all) {
    it(`${family}/${v.name}`, () => {
      if (v.kind === 'concurrent') runConcurrent(v);
      else if (isMulti(v.op!)) runMultiVector(v);
      else runSingle(v);
    });
  }

  it('meets the floors and covers every planner op', () => {
    const conc = all.filter(({ v }) => v.kind === 'concurrent').length;
    const nonBMP = all.filter(({ v }) => v.tags?.includes('non-bmp')).length;
    expect(all.length).toBeGreaterThanOrEqual(120);
    expect(conc).toBeGreaterThanOrEqual(10);
    expect(nonBMP).toBeGreaterThanOrEqual(5);
    const covered = new Set<string>();
    for (const { v } of all) {
      if (v.kind === 'concurrent') {
        covered.add(v.a!.op);
        covered.add(v.b!.op);
      } else covered.add(v.op!);
    }
    // The projects v2 reads held to vectors/projects2/ops.json (cycle.summary, cycle.report).
    for (const c of p2ops?.cases ?? []) covered.add(c.op);
    const { single, multi } = plannerNames();
    expect([...single, ...multi].filter((n) => !covered.has(n))).toEqual([]);
  });
});
