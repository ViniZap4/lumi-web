// The Quadro vivo vectors (lumi-spec vectors/quadro, SPEC-QUADRO-VIVO §16)
// against the TS port: flow.ts, trail.ts, progress.ts, comments.ts,
// boardflow.ts and the comment.* planners. Mirrors go/ops
// quadro_vectors_test.go. Skips without spec/.

import { describe, expect, it } from 'vitest';
import type { IssueStatus } from './core.ts';
import { flowArrows, flowCheck, flowColumns, flowPicker, flowResolve, flowTransitions, validateIssueFlow } from './flow.ts';
import { trailDisplay, trailRecord } from './trail.ts';
import { followTasks, progressLabelPT, taskProgress } from './progress.ts';
import { nextCommentId, parseComments, serializeComment } from './comments.ts';
import { boardFlowColumns, boardFlowYAML, readBoardFlow } from './boardflow.ts';
import { runOp } from './run.ts';
import { apply, normalize } from './edits.ts';

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const sub = import.meta.glob('/spec/vectors/quadro/*.json', { eager: true, import: 'default' }) as Record<string, J>;
const umb = import.meta.glob('../../../../spec/vectors/quadro/*.json', { eager: true, import: 'default' }) as Record<string, J>;
const all = Object.keys(sub).length ? sub : umb;
const get = (n: string): J => Object.entries(all).find(([k]) => k.endsWith('/' + n + '.json'))?.[1] ?? {};
const have = ['flow', 'trail', 'progress', 'follow', 'comments'].every((n) => Object.keys(all).some((k) => k.endsWith('/' + n + '.json')));

const json = (v: unknown) => JSON.parse(JSON.stringify(v ?? null));
const reg = (d: J, r: unknown): IssueStatus[] => (typeof r === 'string' ? d.registries[r] : (r as IssueStatus[]));

describe.skipIf(!have)('quadro vectors (lumi-spec vectors/quadro)', () => {
  it('flow', () => {
    const d = get('flow');
    for (const c of d.validate) expect(validateIssueFlow(reg(d, c.registry)), c.name).toBe(c.error ?? '');
    for (const c of d.columns) expect(flowColumns(reg(d, c.registry))).toEqual(c.columns);
    for (const c of d.transitions) {
      const t = flowTransitions(reg(d, c.registry));
      expect(t.explicit).toBe(c.explicit);
      expect(json(t.targets)).toEqual(c.transitions);
    }
    for (const c of d.arrows) expect(flowArrows(reg(d, c.registry))).toEqual(c.arrows);
    for (const c of d.resolve) expect(json(flowResolve(reg(d, c.registry), c.policy, c.status, c.key, c.trail)), c.name).toEqual(c.expect);
    for (const c of d.vertical) expect(json(flowResolve(reg(d, c.registry), c.policy, c.status, c.key)), c.name).toEqual(c.expect);
    for (const c of d.check) expect(json(flowCheck(reg(d, c.registry), c.policy, c.from, c.to)), c.name).toEqual(c.expect);
    for (const c of d.picker) expect(flowPicker(reg(d, c.registry), c.status), c.name).toEqual(c.expect);
    for (const c of d.note_board) {
      const r = readBoardFlow('---\n' + c.frontmatter + '---\n', c.lanes_in_file);
      expect(r.warning, c.name).toBe('');
      expect(boardFlowColumns(r.flow!, c.lanes_in_file), c.name).toEqual(c.columns);
      const w = boardFlowYAML(r.flow!, '\n');
      expect(w.includes('[[') || w.includes(']]'), w).toBe(false);
      const back = readBoardFlow('---\nkanban-plugin: board\n' + w + '---\n', c.lanes_in_file);
      expect(back.warning).toBe('');
      expect(back.flow).toEqual(r.flow);
    }
  });

  it('trail', () => {
    const d = get('trail');
    for (const c of d.record) {
      const got = trailRecord(reg(d, c.registry), c.trail, c.status, c.to, c.now);
      expect(got, c.name).toEqual(c.expect ?? null);
    }
    for (const c of d.display) expect(json(trailDisplay(reg(d, c.registry), c.trail)), c.name).toEqual(c.expect);
  });

  it('progress', () => {
    for (const c of get('progress').cases) {
      const p = taskProgress(c.text, null, c.today);
      expect({ ...json(p), label_pt: progressLabelPT(p) || null }, c.name).toEqual(c.expect);
    }
  });

  it('follow', () => {
    const d = get('follow');
    for (const c of d.cases) {
      const f = followTasks(reg(d, c.registry), c.rule ?? null, c.policy, c.status, c.before, c.after);
      if (c.expect == null) {
        expect(f.to, c.name).toBe('');
        if (c.reason) expect(f.reason, c.name).toBe(c.reason);
      } else expect({ to: f.to, trigger: f.trigger }, c.name).toEqual(c.expect);
    }
  });

  it('comments', () => {
    const d = get('comments');
    for (const c of d.parse) {
      const { comments, threads } = parseComments(c.text);
      const got = comments.map((x) => {
        if (x.malformed) return { line: x.line, end_line: x.end_line, malformed: true };
        const m: J = { line: x.line, end_line: x.end_line, id: x.id, author: x.author, agent: x.agent, at: x.at, edited: x.edited, fold: x.fold, body: x.body };
        if (x.re) m.re = x.re;
        return m;
      });
      expect(got, c.name).toEqual(c.expect.comments);
      expect(json(threads), c.name).toEqual(c.expect.threads);
    }
    for (const c of d.serialize) {
      expect(serializeComment({ agent: false, edited: false, fold: '', ...c.comment }), c.name).toBe(c.expect);
      const back = parseComments(c.expect + '\n').comments;
      expect(back.length).toBe(1);
      expect(back[0].body).toBe(c.comment.body);
    }
    for (const c of d.roundtrip) {
      const lines = c.text.split('\n');
      for (const x of parseComments(c.text).comments) {
        if (x.malformed) continue;
        expect(serializeComment(x)).toBe(lines.slice(x.line - 1, x.end_line).join('\n'));
      }
    }
    for (const c of d.next_id) expect(nextCommentId(c.text), c.name).toBe(c.expect);
    for (const c of d.plan) {
      const r = runOp(c.op, c.text, c.args, c.ctx);
      if (!r.ok) throw new Error(`${c.name}: ${r.error.message}`);
      expect(apply(c.text, normalize(c.text, r.out.edits)), c.name).toBe(c.expect.text);
      expect(json(r.out.result), c.name).toEqual(c.expect.result);
      if (c.op === 'comment.resolve' || c.op === 'comment.reopen') {
        for (const e of r.out.edits) expect(e.to - e.from + e.insert.length, c.name).toBe(1);
      }
    }
  });
});
