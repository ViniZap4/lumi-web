// SPEC-OPS §8.4 properties (the Go fuzz targets, with fast-check): for
// random texts and ops, a plan is all or nothing, its edits are
// ascending, disjoint and on UTF-16 boundaries, and its inverse restores
// the input. FC_RUNS raises the run count (npm run test:props).

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { runOp } from './run.ts';
import { apply, boundary, inverse } from './edits.ts';
import { scanMarkdown, isTask, lineAddrOf } from './markdown-ops.ts';
import { parseKanban } from './kanban.ts';
import { addrOf } from './board.ts';

const RUNS = Number((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.FC_RUNS ?? 300);

const piece = fc.constantFrom('a', 'é', '😀', ' ', '\t', '\n', '\r\n', '- [ ] ', '- [x] ', '## ', '**Complete**', '  ', '#p1', '@{2026-12-05}', '^k1', '```', '***', '%% kanban:settings', '{', '}', '"', ',');
const text = fc.array(piece, { maxLength: 60 }).map((xs) => xs.join(''));

function checkPlan(input: string, name: string, args: unknown, kind: string): void {
  const r = runOp(name, input, args, { kind });
  if (!r.ok) {
    // all or nothing: an error carries no edits, and is never a planner bug
    expect(r.error.code, r.error.message).not.toBe('internal');
    return;
  }
  const es = r.out.edits;
  for (let i = 0; i < es.length; i++) {
    expect(es[i].from).toBeLessThanOrEqual(es[i].to);
    expect(boundary(input, es[i].from) && boundary(input, es[i].to)).toBe(true);
    if (i > 0) expect(es[i].from).toBeGreaterThan(es[i - 1].to);
  }
  const out = apply(input, es);
  expect(r.out.inverse).toEqual(inverse(input, es));
  expect(apply(out, r.out.inverse)).toBe(input);
}

describe('lumi-ops/1 planner properties', () => {
  it('task ops on any markdown text', () => {
    fc.assert(
      fc.property(text, fc.nat(8), fc.constantFrom('task.toggle', 'task.edit', 'task.delete', 'task.add', 'outline.indent', 'outline.outdent', 'outline.move'), (t, k, op) => {
        const ls = scanMarkdown(t);
        const tasks = ls.map((l, i) => (isTask(l) ? i : -1)).filter((i) => i >= 0);
        const addr = tasks.length ? lineAddrOf(ls, tasks[k % tasks.length], isTask) : { h: '00000000', n: 0 };
        const args: Record<string, unknown> = {
          'task.toggle': { task: addr },
          'task.edit': { task: addr, text: 'novo 😀' },
          'task.delete': { task: addr },
          'task.add': { text: 'x', after: addr },
          'outline.indent': { item: addr },
          'outline.outdent': { item: addr },
          'outline.move': { item: addr, dir: k % 2 ? 'up' : 'down' },
        };
        checkPlan(t, op, args[op], 'markdown');
      }),
      { numRuns: RUNS },
    );
  });

  it('card ops on any board text', () => {
    fc.assert(
      fc.property(text, fc.nat(8), fc.nat(8), fc.constantFrom('card.toggle', 'card.move', 'card.delete', 'card.edit', 'card.archive', 'card.add'), (t, k, j, op) => {
        const b = parseKanban(t);
        const cards = b.lanes.flatMap((l) => l.cards);
        if (!b.lanes.length) return;
        const card = cards.length ? addrOf(b, cards[k % cards.length]) : { h: '00000000', i: 0 };
        const lane = { title: b.lanes[j % b.lanes.length].title, i: j % b.lanes.length };
        const args: Record<string, unknown> = {
          'card.toggle': { card },
          'card.move': { card, to_lane: lane, to_index: k },
          'card.delete': { card },
          'card.edit': { card, text: 'texto\ncontinua' },
          'card.archive': { card },
          'card.add': { lane, text: 'novo', index: k },
        };
        checkPlan(t, op, args[op], 'board');
      }),
      { numRuns: RUNS },
    );
  });
});
