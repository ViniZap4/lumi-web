// Planner dispatch (port of go/ops run.go): runOp plans a single-note op,
// runMulti a multi-note op. Both normalise the edits, compute the
// inverse and the meta inverse, and turn failures into OpError.

import { planIssueLinkAdd, planIssueLinkRemove } from './issue-links.ts';
import { ErrInvalidArgs, ErrUnknownOp, ErrUnsupportedModel, FrontmatterExternal, OpError, PlanCtx, errf, type Ctx } from './core.ts';
import { apply, inverse, normalize } from './edits.ts';
import { metaEmpty, metaInverse } from './meta.ts';
import { asOpError, runPlanner, type Planner, type RunResult } from './run-core.ts';
import {
  planNoteAppend,
  planNoteEdit,
  planNoteMetaSet,
  planNoteOutline,
  planNoteRead,
  planOutlineAdd,
  planOutlineIndent,
  planOutlineMove,
  planTaskAdd,
  planTaskDelete,
  planTaskEdit,
  planTaskSetStatus,
  planTaskToggle,
} from './markdown-ops.ts';
import {
  planBoardRead,
  planCardAdd,
  planCardArchive,
  planCardDelete,
  planCardEdit,
  planCardMove,
  planCardSetMeta,
  planCardSetStatus,
  planCardToggle,
  planLaneAdd,
  planLaneDelete,
  planLaneMove,
  planLaneRename,
  planLaneSetWip,
} from './board.ts';
import {
  planCanvasEdgeAdd,
  planCanvasEdgeRemove,
  planCanvasGroup,
  planCanvasLayout,
  planCanvasNodeAdd,
  planCanvasNodeRemove,
  planCanvasNodeUpdate,
  planCanvasRead,
} from './canvas.ts';
import { multiPlanners as baseMulti, planSprintStatus, type MultiPlanner } from './multi.ts';
import { planAgendaRead, planDailyOpen, planDateSet } from './dates-ops.ts';
import { planBoardSettingsSet } from './board-settings.ts';
import { projectPlanners } from './projects.ts';
import { planIssueList2 } from './projects2.ts';
import { planCycleReport, planCycleSummary } from './projects2-cycles.ts';
import { planIssueMove2, planIssueSet2 } from './projects2-write.ts';
import { planLinksConvertParts, planNoteMoveRefs } from './refpaths.ts';
import { planTaskProgress } from './progress.ts';
import { planCardTaskSetStatus } from './quadro-ops.ts';
import { planBoardFlowSet } from './boardflow.ts';
import { planCommentAdd, planCommentDelete, planCommentEdit, planCommentList, planCommentReopen, planCommentReply, planCommentResolve } from './comments.ts';
// issue.create's template rendering (SPEC-TEMPLATES) registers itself.
import './issue-templater.ts';
import { planNoteCreate, planTaskPromote, planTemplateInsert, planTemplateList } from './templates.ts';
import type { MultiIn, MultiOutput, Output, Step } from './plan.ts';
export type { RunResult } from './run-core.ts';


/** Single-note planners, by registry name. */
const planners: Record<string, Planner> = {
  'note.read': planNoteRead,
  'note.outline': planNoteOutline,
  'note.append': planNoteAppend,
  'note.edit': planNoteEdit,
  'note.meta.set': planNoteMetaSet,
  'task.toggle': planTaskToggle,
  'task.add': planTaskAdd,
  'task.edit': planTaskEdit,
  'task.delete': planTaskDelete,
  'board.read': planBoardRead,
  'card.add': planCardAdd,
  'card.edit': planCardEdit,
  'card.toggle': planCardToggle,
  'card.move': planCardMove,
  'card.delete': planCardDelete,
  'card.archive': planCardArchive,
  'card.setMeta': planCardSetMeta,
  'lane.add': planLaneAdd,
  'lane.rename': planLaneRename,
  'lane.move': planLaneMove,
  'lane.delete': planLaneDelete,
  'lane.setWip': planLaneSetWip,
  'board.settings.set': planBoardSettingsSet,
  'sprint.status': planSprintStatus,
  'canvas.read': planCanvasRead,
  'canvas.node.add': planCanvasNodeAdd,
  'canvas.node.update': planCanvasNodeUpdate,
  'canvas.node.remove': planCanvasNodeRemove,
  'canvas.edge.add': planCanvasEdgeAdd,
  'canvas.edge.remove': planCanvasEdgeRemove,
  'canvas.group': planCanvasGroup,
  'canvas.layout': planCanvasLayout,
  'outline.add': planOutlineAdd,
  'outline.indent': (t, r, c) => planOutlineIndent(t, r, c, false),
  'outline.outdent': (t, r, c) => planOutlineIndent(t, r, c, true),
  'outline.move': planOutlineMove,
  // SPEC-DATES
  'date.set': planDateSet,
  // SPEC-PROJECTS
  'task.setStatus': planTaskSetStatus,
  'card.setStatus': planCardSetStatus,
  // SPEC-TEMPLATES
  'template.insert': planTemplateInsert,
  // SPEC-QUADRO-VIVO
  'task.progress': planTaskProgress,
  'card.task.setStatus': planCardTaskSetStatus,
  'board.flow.set': planBoardFlowSet,
  'comment.list': planCommentList,
  'comment.add': planCommentAdd,
  'comment.reply': planCommentReply,
  'comment.resolve': planCommentResolve,
  'comment.reopen': planCommentReopen,
  'comment.edit': planCommentEdit,
  'comment.delete': planCommentDelete,
  // SPEC-PROJECTS §3.4 (issue links, 1.12.0)
  'issue.link.add': planIssueLinkAdd,
  'issue.link.remove': planIssueLinkRemove,
};

/** Multi-note (and vault-scope) planners, by registry name. */
const multiPlanners: Record<string, MultiPlanner> = {
  ...baseMulti,
  'agenda.read': planAgendaRead,
  'daily.open': planDailyOpen,
  // SPEC-PROJECTS
  ...projectPlanners,
  // SPEC-PROJECTS-V2: the read side under projects.model 2 (writes are executor-planned)
  'issue.list': (inp, raw, ctx) => (ctx.projects?.model === 2 ? planIssueList2(inp, raw, ctx) : projectPlanners['issue.list'](inp, raw, ctx)),
  // cycle points (1.13.0, SPEC-NAVEGACAO-PROJETOS §6.1.1): model 2 only
  'cycle.summary': v2Only(planCycleSummary),
  'cycle.report': v2Only(planCycleReport),
  // the status paths of the v2 writes (flow_policy block, trail; SPEC-QUADRO-VIVO §4.1, §5)
  'issue.move': (inp, raw, ctx) => (ctx.projects?.model === 2 ? planIssueMove2(inp, raw, ctx) : projectPlanners['issue.move'](inp, raw, ctx)),
  'issue.set': (inp, raw, ctx) => (ctx.projects?.model === 2 ? planIssueSet2(inp, raw, ctx) : projectPlanners['issue.set'](inp, raw, ctx)),
  // frontmatter references as paths (SPEC-PROJECTS-V2 §3.4, SPEC-OPS §7.8)
  'links.convert': planLinksConvertParts,
  'note.move': planNoteMoveRefs,
  // SPEC-TEMPLATES
  'note.create': planNoteCreate,
  'template.list': planTemplateList,
  'task.promote': planTaskPromote,
};

function v2Only(p: MultiPlanner): MultiPlanner {
  return (inp, raw, ctx) => {
    if (ctx.projects?.model !== 2) throw errf(ErrUnsupportedModel, 'this op needs projects.model 2');
    return p(inp, raw, ctx);
  };
}

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** Every op this package plans, sorted. */
export function plannerNames(): { single: string[]; multi: string[] } {
  return { single: Object.keys(planners).sort(), multi: Object.keys(multiPlanners).sort() };
}

export function isMulti(name: string): boolean {
  return has(multiPlanners, name);
}

export function isPlanned(name: string): boolean {
  return has(planners, name) || has(multiPlanners, name);
}

/** Plans a single-note op against text. Never throws. */
export function runOp(name: string, text: string, args: unknown, ctx: Ctx | PlanCtx = {}): RunResult<Output> {
  try {
    return { ok: true, out: runOpOrThrow(name, text, args, ctx) };
  } catch (e) {
    return { ok: false, error: asOpError(e) };
  }
}

/** runOp that throws its OpError. */
export function runOpOrThrow(name: string, text: string, args: unknown, ctx: Ctx | PlanCtx = {}): Output {
  if (!has(planners, name)) throw errf(ErrUnknownOp, `unknown op "${name}"`);
  checkLinkStyle(ctx instanceof PlanCtx ? ctx : new PlanCtx(ctx));
  return runPlanner(planners[name], text, args, ctx);
}

/** Plans a multi-note op. Never throws. */
export function runMulti(name: string, input: MultiIn, args: unknown, ctx: Ctx | PlanCtx = {}): RunResult<MultiOutput> {
  try {
    if (!has(multiPlanners, name)) throw errf(ErrUnknownOp, `unknown op "${name}"`);
    const c = ctx instanceof PlanCtx ? ctx.copy() : new PlanCtx(ctx);
    if (c.frontmatter === '') c.frontmatter = FrontmatterExternal;
    checkLinkStyle(c);
    const inp = { notes: input.notes ?? {}, paths: input.paths ?? [] };
    const { steps, result } = multiPlanners[name](inp, args, c);
    const out: MultiOutput = { steps: [] };
    if (result !== undefined && result !== null) out.result = result;
    for (const s of steps) {
      let es;
      try {
        es = normalize(s.text, s.edits);
      } catch (e) {
        throw new OpError('internal', `planner produced bad edits for ${s.note}: ${(e as Error).message}`);
      }
      const st: Step = { note: s.note, edits: es, inverse: inverse(s.text, es) };
      if (s.create) st.create = true;
      if (s.moveTo) st.move_to = s.moveTo;
      if (s.kind) st.kind = s.kind;
      if (s.meta && !metaEmpty(s.meta)) {
        st.meta = s.meta;
        if (!s.create) st.meta_inverse = metaInverse(s.cur ?? inp.notes[s.note]?.meta ?? null, s.meta);
      }
      out.steps.push(st);
    }
    return { ok: true, out };
  } catch (e) {
    return { ok: false, error: asOpError(e) };
  }
}

/** Applies an op's planned edits to text (tests, previews). */
export function applyOutput(text: string, out: Output): string {
  return apply(text, out.edits);
}

function checkLinkStyle(c: PlanCtx): void {
  if (c.linkStyle !== '' && c.linkStyle !== 'markdown' && c.linkStyle !== 'wiki') throw errf(ErrInvalidArgs, 'ctx.link_style must be markdown or wiki');
}
