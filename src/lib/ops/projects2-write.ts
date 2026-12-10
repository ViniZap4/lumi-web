// Projects v2 status writes, port of the status paths of go/ops
// projects2_ops.go planIssueMove2 / planIssueSet2 (SPEC-PROJECTS-V2 §7,
// SPEC-QUADRO-VIVO §4.1/§5): flow_policy block and the `trail`. The rest
// of the v2 writes (rank anchors, other fields, creates) is planned by the
// executor on bound books; here those arguments answer `not_planned_here`
// so a local caller never half-applies one.

import { ErrAmbiguous, ErrInvalidArgs, ErrNotFound, ErrUnsupportedModel, ErrWrongKind, OpError, argStr, argsObj, errf, goSort, isRecord, oneLine, trimSpace, type PlanCtx } from './core.ts';
import { withMeta } from './meta.ts';
import { noteCtx, type MultiPlanner } from './multi.ts';
import { Patch } from './patch.ts';
import { loadBook, RefAmbiguous, RefOK, RefStale, type Book, type IssueRow } from './projects2.ts';
import { statusWrite } from './quadro-ops.ts';
import type { Plan, RawStep } from './plan.ts';

/** A v2 write this port does not plan (the executor does). */
export const ErrNotPlannedHere = 'not_planned_here';

const reKeyArg = /^[A-Za-z][A-Za-z0-9]*-[0-9]+$/;

const mdPath = (s: string) => {
  s = trimSpace(s);
  return s.endsWith('.md') ? s : s + '.md';
};

function refuseV1Args(raw: unknown, names: string[]): void {
  if (!isRecord(raw)) return;
  for (const n of names) if (Object.prototype.hasOwnProperty.call(raw, n)) throw errf(ErrUnsupportedModel, `the argument "${n}" belongs to projects.model 1`, { arg: n });
}

/** An issue argument: `KEY`, a path, a link or a name. */
export function findIssue(b: Book, arg: string): IssueRow {
  arg = trimSpace(arg);
  if (arg === '') throw errf(ErrInvalidArgs, 'an issue is required');
  if (reKeyArg.test(arg)) {
    const hits = b.rows.filter((r) => r.key === arg);
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) throw errf(ErrAmbiguous, `the key ${arg} is used by ${hits.length} issues`, { paths: goSort(hits.map((r) => r.path)) });
  }
  const r = b.byPath.get(mdPath(arg));
  if (r) return r;
  if (Object.prototype.hasOwnProperty.call(b.inp.notes, mdPath(arg))) throw errf(ErrWrongKind, `${mdPath(arg)} is not an issue (lumi: issue)`);
  const res = b.resolve('issue', '', arg);
  if ((res.state === RefOK || res.state === RefStale) && res.path) return b.byPath.get(res.path)!;
  if (res.state === RefAmbiguous) throw errf(ErrAmbiguous, `${JSON.stringify(arg)} matches several issues`);
  throw errf(ErrNotFound, `issue ${JSON.stringify(arg)} not found`);
}

function patchStep(b: Book, p: string, pt: Patch): RawStep | null {
  if (pt.empty()) return null;
  const n = b.inp.notes[p];
  const plan: Plan = { edits: [] };
  withMeta(n.text, noteCtx(b.ctx, p, n), plan, pt.meta());
  return { note: p, text: n.text, edits: plan.edits, meta: plan.meta, cur: pt.cur };
}

function setStatus(b: Book, ctx: PlanCtx, r: IssueRow, s: string, pt: Patch): string {
  const st = b.reg.status(s);
  if (!st) throw errf(ErrInvalidArgs, `unknown status ${JSON.stringify(s)}`);
  statusWrite(ctx, ctx.flowPolicy, b.reg, r.meta, pt, r.status, st, b.today);
  return st.id;
}

/** issue.move (model 2): {issue, status} with flow and trail. */
export const planIssueMove2: MultiPlanner = (inp, raw, ctx) => {
  refuseV1Args(raw, ['card', 'from', 'board', 'to_lane', 'to_index']);
  const a = argsObj(raw, ['issue', 'status', 'before', 'after']);
  const status = argStr(a, 'status');
  const before = argStr(a, 'before');
  const after = argStr(a, 'after');
  if (status === '' && before === '' && after === '') throw errf(ErrInvalidArgs, 'issue.move needs a status or a before / after anchor');
  const b = loadBook(inp, ctx);
  const r = findIssue(b, argStr(a, 'issue'));
  const pt = new Patch(r.meta);
  const res: Record<string, unknown> = { issue: r.path, key: r.key };
  if (status !== '') res.status = setStatus(b, ctx, r, status, pt);
  if (before !== '' || after !== '' || ctx.neighbors != null) throw new OpError(ErrNotPlannedHere, 'rank anchors are planned by the executor');
  const steps: RawStep[] = [];
  const st = patchStep(b, r.path, pt);
  if (st) steps.push(st);
  res.changed = steps.length > 0;
  return { steps, result: res };
};

/** issue.set (model 2): the status field (with flow and trail) and title. */
export const planIssueSet2: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['issue', 'field', 'value']);
  const field = argStr(a, 'field');
  if (['epic', 'milestone', 'sprint', 'target', 'tags'].includes(field)) throw errf(ErrUnsupportedModel, `the field "${field}" belongs to projects.model 1`, { field });
  const b = loadBook(inp, ctx);
  const r = findIssue(b, argStr(a, 'issue'));
  const pt = new Patch(r.meta);
  const res: Record<string, unknown> = { issue: r.path, field };
  const v = a.value;
  if (field === 'status') {
    const s = typeof v === 'string' ? oneLine(v) : '';
    if (s === '') throw errf(ErrInvalidArgs, 'status is required (it cannot be unset)');
    res.status = setStatus(b, ctx, r, s, pt);
  } else if (field === 'title') {
    const s = typeof v === 'string' ? oneLine(v) : '';
    if (s === '') throw errf(ErrInvalidArgs, 'title is a non-empty string');
    pt.put('title', s);
  } else throw new OpError(ErrNotPlannedHere, `issue.set ${field} is planned by the executor`);
  const steps: RawStep[] = [];
  const st = patchStep(b, r.path, pt);
  if (st) steps.push(st);
  res.changed = steps.length > 0;
  return { steps, result: res };
};
