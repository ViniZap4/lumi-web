// Multi-note ops (SPEC-OPS §4.4), port of go/ops multi.go: creates and
// cross-note moves as ordered single-note steps, inserts before deletes.

import {
  DAY_MS,
  ErrConflict,
  ErrInvalidArgs,
  ErrNotFound,
  ErrWrongKind,
  argNumPtr,
  argStr,
  argStrList,
  argsObj,
  errf,
  fields,
  formatISODate,
  goCompare,
  hash,
  oneLine,
  pad2,
  parseISODate,
  trimRight,
  trimSpace,
  type PlanCtx,
} from './core.ts';
import { apply, diffRange, mergeTouching, type Edit } from './edits.ts';
import { cardBody, cardDeleteRange, cardInsertion, isKanbanText, parseKanban, buildKanban, type Board, type Card, type Lane } from './kanban.ts';
import { addrOf, cardID, decodeCardAddr, decodeLaneRef, firstLine, needBoard, resolveCard, resolveLane, type CardAddr } from './board.ts';
import { findFrontmatter, planMetaInline, readFrontmatter, validateMetaPatch, withMeta } from './meta.ts';
import { metaOf, parseTokens, type CardMeta } from './tokens.ts';
import { autoSides, buildCanvasText, buildNode, canvasSides, decodeNodeSpec, roundJS, validateNodeSpec, CANVAS_GAP, type CNode, type JVal } from './canvas.ts';
import type { MultiIn, NoteIn, Plan, RawStep } from './plan.ts';
import { LinkIndex, LinkStyleWiki, linkFiles, markdownLink, planLinksConvert, planNoteMove } from './links.ts';
import { buildCreate, ctxRule, promoteTemplate, promoteTitle, sourceLink, templateVars, tplCreate } from './templates.ts';
import { promoteRule, ruleFileName, ruleFolder } from './template-render.ts';
import { agendaNoteTitle } from './dates-ops.ts';

export type MultiPlanner = (inp: Required<MultiIn>, raw: unknown, ctx: PlanCtx) => { steps: RawStep[]; result: unknown };

export function exists(inp: Required<MultiIn>, p: string): boolean {
  return Object.prototype.hasOwnProperty.call(inp.notes, p) || inp.paths.includes(p);
}

export function noteOf(inp: Required<MultiIn>, p: string): NoteIn {
  if (!Object.prototype.hasOwnProperty.call(inp.notes, p)) throw errf(ErrNotFound, `note "${p}" not found`);
  return inp.notes[p];
}

export function noteCtx(ctx: PlanCtx, p: string, n: NoteIn): PlanCtx {
  const c = ctx.copy();
  c.path = p;
  c.kind = n.kind || kindOfPath(p, n.text);
  c.meta = n.meta ?? null;
  return c;
}

export function kindOfPath(p: string, text: string): string {
  if (p.endsWith('.canvas')) return 'canvas';
  if (isKanbanText(text)) return 'board';
  return 'markdown';
}

export function noteMeta(n: NoteIn, ctx: PlanCtx): Record<string, unknown> {
  if (ctx.inline()) return readFrontmatter(n.text) ?? {};
  return n.meta ?? {};
}

/** A new note: body text plus frontmatter meta (folded into the text in
 *  inline mode). */
export function createStep(p: string, kind: string, body: string, meta: Record<string, unknown> | null, ctx: PlanCtx): RawStep {
  const st: RawStep = { note: p, create: true, kind, text: '', edits: [] };
  let text = body;
  if (meta && Object.keys(meta).length > 0 && kind !== 'canvas') {
    if (ctx.inline()) text = apply(body, planMetaInline(body, { set: meta }));
    else st.meta = { set: meta };
  }
  if (text !== '') st.edits = [{ from: 0, to: 0, insert: text }];
  return st;
}

export function boardBody(lanes: string[], complete: ReadonlySet<string>, ctx: PlanCtx): string {
  const full = buildKanban(lanes, complete);
  if (ctx.inline()) return full;
  return full.slice(findFrontmatter(full).end);
}

const reBadPath = /(^|\/)\.\.?(\/|$)|^\/|\\/;

export function cleanPath(p: string, ext: string): string {
  p = trimSpace(p);
  if (p === '' || reBadPath.test(p) || p.includes('\x00')) throw errf(ErrInvalidArgs, `invalid path "${p}"`);
  if (ext !== '' && !p.endsWith(ext)) p += ext;
  return p;
}

// ---- posix path (Go "path") ----------------------------------------------------

function pathClean(p: string): string {
  if (p === '') return '.';
  const rooted = p.startsWith('/');
  const out: string[] = [];
  for (const seg of p.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (out.length && out[out.length - 1] !== '..') out.pop();
      else if (!rooted) out.push('..');
      continue;
    }
    out.push(seg);
  }
  const s = out.join('/');
  return rooted ? '/' + s : s || '.';
}

export function pathJoin(...parts: string[]): string {
  const ne = parts.filter((x) => x !== '');
  return ne.length ? pathClean(ne.join('/')) : '';
}

export function pathDir(p: string): string {
  const i = p.lastIndexOf('/');
  return pathClean(p.slice(0, i + 1));
}

export function pathBase(p: string): string {
  if (p === '') return '.';
  while (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  const i = p.lastIndexOf('/');
  return i >= 0 ? p.slice(i + 1) || '/' : p;
}

// ---- creates ------------------------------------------------------------

const planBoardCreate: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['path', 'lanes', 'complete']);
  const p = cleanPath(argStr(a, 'path'), '.md');
  let lanes = argStrList(a, 'lanes');
  const complete = argStr(a, 'complete');
  if (exists(inp, p)) throw errf(ErrConflict, `${p} exists`);
  if (!lanes.length) lanes = ['A fazer', 'Fazendo', 'Feito'];
  lanes = lanes.map((l) => {
    const t = oneLine(l);
    if (t === '') throw errf(ErrInvalidArgs, 'lane titles must not be empty');
    return t;
  });
  const done = new Set(complete !== '' ? [complete] : []);
  const meta = ctx.inline() ? null : { 'kanban-plugin': 'board' };
  return { steps: [createStep(p, 'board', boardBody(lanes, done, ctx), meta, ctx)], result: { path: p, lanes } };
};

const planCanvasCreate: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['path', 'nodes', 'edges']);
  const p = cleanPath(argStr(a, 'path'), '.canvas');
  if (a.nodes != null && !Array.isArray(a.nodes)) throw errf(ErrInvalidArgs, 'args: nodes must be a list');
  if (a.edges != null && !Array.isArray(a.edges)) throw errf(ErrInvalidArgs, 'args: edges must be a list');
  const edgeArgs = ((a.edges ?? []) as unknown[]).map((e) => {
    const o = argsObj(e, ['id', 'from', 'to', 'from_side', 'to_side', 'label']);
    return { id: argStr(o, 'id'), from: argStr(o, 'from'), to: argStr(o, 'to'), fromSide: argStr(o, 'from_side'), toSide: argStr(o, 'to_side'), label: argStr(o, 'label') };
  });
  if (exists(inp, p)) throw errf(ErrConflict, `${p} exists`);
  let nodes: JVal[] = [];
  const edges: JVal[] = [];
  const byID = new Map<string, CNode>();
  ((a.nodes ?? []) as unknown[]).forEach((rn, i) => {
    const s = decodeNodeSpec(rn);
    validateNodeSpec(s);
    if (s.id === '') s.id = ctx.nextCanvasID();
    if (byID.has(s.id)) throw errf(ErrInvalidArgs, `duplicate node id "${s.id}"`);
    const w = s.width ?? 250;
    const h = s.height ?? 60;
    // default layout: a 4-column grid
    const x = s.x ?? (i % 4) * (250 + CANVAS_GAP);
    const y = s.y ?? Math.floor(i / 4) * (60 + CANVAS_GAP) * 2;
    const n = buildNode(s, x, y, w, h);
    byID.set(s.id, { id: s.id, typ: s.type, x: roundJS(x), y: roundJS(y), w: roundJS(w), h: roundJS(h), raw: n });
    nodes = s.type === 'group' ? [n, ...nodes] : [...nodes, n];
  });
  for (const e of edgeArgs) {
    const f = byID.get(e.from);
    const t = byID.get(e.to);
    if (!f || !t) throw errf(ErrInvalidArgs, `edge endpoint "${e.from}"/"${e.to}" is not a node`);
    const id = e.id || ctx.nextCanvasID();
    let [fs, ts] = autoSides(f, t);
    if (e.fromSide !== '') fs = e.fromSide;
    if (e.toSide !== '') ts = e.toSide;
    if (!canvasSides.has(fs) || !canvasSides.has(ts)) throw errf(ErrInvalidArgs, 'invalid edge side');
    const ev: JVal = { k: 'obj', obj: [['id', { k: 'str', s: id }], ['fromNode', { k: 'str', s: e.from }], ['fromSide', { k: 'str', s: fs }], ['toNode', { k: 'str', s: e.to }], ['toSide', { k: 'str', s: ts }]] };
    if (e.label !== '') ev.obj.push(['label', { k: 'str', s: e.label }]);
    edges.push(ev);
  }
  return { steps: [createStep(p, 'canvas', buildCanvasText(nodes, edges), null, ctx)], result: { path: p, nodes: nodes.length, edges: edges.length } };
};

// ---- projects and sprints ------------------------------------------------------

const reProjectKey = /^[A-Z][A-Z0-9]{1,9}$/;

const planProjectCreate: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['path', 'key', 'name', 'owner', 'cadence', 'workflow']);
  const pathArg = argStr(a, 'path');
  const key = argStr(a, 'key');
  const nameArg = argStr(a, 'name');
  const owner = argStr(a, 'owner');
  let cadence = argStr(a, 'cadence');
  const workflow = argStrList(a, 'workflow');
  const dir = cleanPath(pathArg.endsWith('/') ? pathArg.slice(0, -1) : pathArg, '');
  if (!reProjectKey.test(key)) throw errf(ErrInvalidArgs, 'key must be 2-10 capitals/digits starting with a letter');
  if (cadence === '') cadence = '2w';
  if (!['1w', '2w', '3w', '4w'].includes(cadence)) throw errf(ErrInvalidArgs, 'cadence is 1w, 2w, 3w or 4w');
  let name = oneLine(nameArg);
  if (name === '') name = pathBase(dir);
  const pm = dir + '/project.md';
  const bl = dir + '/backlog.md';
  if (exists(inp, pm) || exists(inp, bl)) throw errf(ErrConflict, `${dir} already holds a project`);
  const meta: Record<string, unknown> = { lumi: 'project', key, status: 'active', cadence, title: name };
  if (owner !== '') meta.owner = owner;
  if (workflow.length) meta.workflow = workflow.map(oneLine);
  const steps = [createStep(pm, 'markdown', '# ' + name + '\n', meta, ctx)];
  const bmeta = ctx.inline() ? null : { 'kanban-plugin': 'board' };
  steps.push(createStep(bl, 'board', boardBody(['Ideias', 'Pronto', 'Refinar'], new Set(), ctx), bmeta, ctx));
  return { steps, result: { project: pm, backlog: bl } };
};

/** The folder holding project.md for a note path ("" when none). */
function projectRoot(inp: Required<MultiIn>, p: string): string {
  let d = pathDir(p);
  for (let i = 0; i < 3 && d !== '.' && d !== '/'; i++) {
    if (exists(inp, d + '/project.md')) return d;
    d = pathDir(d);
  }
  if (exists(inp, 'project.md')) return '.';
  return '';
}

/** ISO year and week of a UTC day. */
function isoWeek(t: number): [number, number] {
  const d = new Date(t);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  const thu = new Date(t + (3 - day) * DAY_MS);
  const y = thu.getUTCFullYear();
  const jan1 = Date.UTC(y, 0, 1);
  return [y, 1 + Math.floor((thu.getTime() - jan1) / DAY_MS / 7)];
}

function cadenceDays(c: string): number {
  if (c.length === 2 && c[1] === 'w' && c[0] >= '1' && c[0] <= '4') return Number(c[0]) * 7;
  return 14;
}

const planSprintCreate: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['project', 'start', 'end', 'name', 'goal', 'capacity', 'lanes']);
  const project = argStr(a, 'project');
  let start = argStr(a, 'start');
  let end = argStr(a, 'end');
  const nameArg = argStr(a, 'name');
  const goal = argStr(a, 'goal');
  const capacity = argNumPtr(a, 'capacity');
  let lanes = argStrList(a, 'lanes');
  const dir = project.endsWith('/') ? project.slice(0, -1) : project;
  const pm = dir === '' || dir === '.' ? 'project.md' : dir + '/project.md';
  if (!Object.prototype.hasOwnProperty.call(inp.notes, pm)) throw errf(ErrNotFound, `${pm} not found`);
  const pmeta = noteMeta(inp.notes[pm], ctx);
  if (start === '') start = ctx.today();
  const st = parseISODate(start);
  if (st == null) throw errf(ErrInvalidArgs, 'start must be YYYY-MM-DD');
  const cad = typeof pmeta.cadence === 'string' ? pmeta.cadence : '';
  if (end === '') end = formatISODate(st + (cadenceDays(cad) - 1) * DAY_MS);
  else {
    const en = parseISODate(end);
    if (en == null || en < st) throw errf(ErrInvalidArgs, 'end must be YYYY-MM-DD on or after start');
  }
  let name = oneLine(nameArg);
  if (name === '') {
    const [y, w] = isoWeek(st);
    name = `${y}-S${pad2(w)}`;
  }
  const p = cleanPath(pathJoin(dir, 'sprints', name), '.md');
  if (exists(inp, p)) throw errf(ErrConflict, `${p} exists`);
  if (!lanes.length && Array.isArray(pmeta.workflow)) lanes = pmeta.workflow.filter((w): w is string => typeof w === 'string' && w !== '');
  if (!lanes.length) lanes = ['A fazer', 'Fazendo', 'Revisão', 'Feito'];
  const meta: Record<string, unknown> = { lumi: 'sprint', start, end, status: 'active', 'kanban-plugin': 'board' };
  if (goal !== '') meta.goal = oneLine(goal);
  if (capacity !== undefined) meta.capacity = capacity;
  const body = boardBody(lanes, new Set([lanes[lanes.length - 1]]), ctx);
  if (ctx.inline()) delete meta['kanban-plugin']; // already in the BuildKanban block
  return { steps: [createStep(p, 'board', body, meta, ctx)], result: { path: p, name, start, end } };
};

function appendIDFirstLine(body: string, id: string): string {
  const nl = body.indexOf('\n');
  let first = nl < 0 ? body : body.slice(0, nl);
  const cr = first.endsWith('\r');
  first = trimRight(cr ? first.slice(0, -1) : first, ' \t') + ' ^' + id;
  if (cr) first += '\r';
  return nl < 0 ? first : first + '\n' + body.slice(nl + 1);
}

/** A card body whose first line carries a ^id. */
function withBlockID(b: Board, c: Card, ctx: PlanCtx): string {
  const body = cardBody(b, c);
  if (cardID(b, c) !== '') return body;
  return appendIDFirstLine(body, ctx.nextBlockID());
}

function insertCards(b: Board, lane: Lane, bodies: string[]): Edit {
  const ins = cardInsertion(b, lane, lane.cards.length, null);
  return { from: ins.at, to: ins.at, insert: ins.before + bodies.join(b.eol) + ins.after };
}

function deleteCards(b: Board, cs: Card[]): Edit[] {
  return mergeTouching(cs.map((c) => {
    const [f, t] = cardDeleteRange(b, c);
    return { from: f, to: t, insert: '' };
  }));
}

function boardOf(inp: Required<MultiIn>, p: string, ctx: PlanCtx): { b: Board; n: NoteIn; c: PlanCtx } {
  const n = noteOf(inp, p);
  const c = noteCtx(ctx, p, n);
  if (c.kind !== 'board') throw errf(ErrWrongKind, `${p} is not a board`);
  return { b: parseKanban(n.text), n, c };
}

const planSprintPlan: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['sprint', 'backlog', 'cards', 'lane']);
  const sprint = argStr(a, 'sprint');
  let backlog = argStr(a, 'backlog');
  if (a.cards != null && !Array.isArray(a.cards)) throw errf(ErrInvalidArgs, 'args: cards must be a list');
  const cards = ((a.cards ?? []) as unknown[]).map((x) => decodeCardAddr(x));
  const laneRef = a.lane == null ? null : decodeLaneRef(a.lane);
  if (!cards.length) throw errf(ErrInvalidArgs, 'cards is empty');
  if (backlog === '') {
    const root = projectRoot(inp, sprint);
    if (root === '') throw errf(ErrInvalidArgs, 'backlog is required outside a project');
    backlog = pathJoin(root, 'backlog.md');
  }
  const S = boardOf(inp, sprint, ctx);
  const B = boardOf(inp, backlog, ctx);
  if (!S.b.lanes.length) throw errf(ErrInvalidArgs, 'the sprint board has no lanes');
  const lane = laneRef ? resolveLane(S.b, S.c, laneRef) : S.b.lanes[0];
  const src: Card[] = [];
  const bodies: string[] = [];
  for (const ad of cards) {
    const c = resolveCard(B.b, B.c, ad);
    if (src.includes(c)) throw errf(ErrInvalidArgs, 'card listed twice');
    src.push(c);
    bodies.push(withBlockID(B.b, c, ctx));
  }
  const ins = insertCards(S.b, lane, bodies);
  const steps: RawStep[] = [
    { note: sprint, text: S.n.text, edits: [ins] },
    { note: backlog, text: B.n.text, edits: deleteCards(B.b, src) },
  ];
  const after = parseKanban(apply(S.n.text, [ins]));
  const addrs: CardAddr[] = [];
  for (const l of after.lanes) {
    if (l.index === lane.index) for (const c of l.cards.slice(l.cards.length - bodies.length)) addrs.push(addrOf(after, c));
  }
  return { steps, result: { cards: addrs } };
};

const planSprintClose: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['sprint', 'carry', 'next', 'backlog']);
  const sprint = argStr(a, 'sprint');
  let carry = argStr(a, 'carry');
  const next = argStr(a, 'next');
  const backlog = argStr(a, 'backlog');
  if (carry === '') carry = 'backlog';
  let target: string;
  if (carry === 'next') {
    if (next === '') throw errf(ErrInvalidArgs, 'carry=next needs next');
    target = next;
  } else if (carry === 'backlog') {
    target = backlog;
    if (target === '') {
      const root = projectRoot(inp, sprint);
      if (root === '') throw errf(ErrInvalidArgs, 'backlog is required outside a project');
      target = pathJoin(root, 'backlog.md');
    }
  } else throw errf(ErrInvalidArgs, 'carry is next or backlog');
  const S = boardOf(inp, sprint, ctx);
  const smeta = noteMeta(S.n, S.c);
  if (smeta.status === 'closed') return { steps: [], result: { carried: 0, to: target, already_closed: true } };
  const open: Card[] = [];
  const bodies: string[] = [];
  for (const l of S.b.lanes) {
    if (l.complete) continue;
    for (const c of l.cards) {
      if (!c.checked) {
        open.push(c);
        bodies.push(withBlockID(S.b, c, ctx));
      }
    }
  }
  const steps: RawStep[] = [];
  if (open.length) {
    const T = boardOf(inp, target, ctx);
    if (!T.b.lanes.length) throw errf(ErrInvalidArgs, `${target} has no lanes`);
    steps.push({ note: target, text: T.n.text, edits: [insertCards(T.b, T.b.lanes[0], bodies)] });
  }
  const plan: Plan = { edits: deleteCards(S.b, open) };
  withMeta(S.n.text, S.c, plan, { set: { status: 'closed' } });
  steps.push({ note: sprint, text: S.n.text, edits: plan.edits, meta: plan.meta, cur: smeta });
  return { steps, result: { carried: open.length, to: target } };
};

// ---- reads ------------------------------------------------------------------

function cardEst(m: CardMeta): number {
  return m.est ?? 1;
}

export function sprintStatus(b: Board, meta: Record<string, unknown> | null, today: string): Record<string, unknown> {
  const res: Record<string, unknown> = {};
  const lanes: Record<string, unknown>[] = [];
  let total = 0;
  let done = 0;
  const all: { m: CardMeta; finished: boolean }[] = [];
  const overdue: CardAddr[] = [];
  for (const l of b.lanes) {
    let est = 0;
    for (const c of l.cards) {
      const m = metaOf(firstLine(b, c));
      const e = cardEst(m);
      est += e;
      total += e;
      const fin = l.complete || c.checked;
      if (fin) done += e;
      all.push({ m, finished: fin });
      if (!fin && m.due && goCompare(m.due, today) < 0) overdue.push(addrOf(b, c));
    }
    lanes.push({ title: l.title, cards: l.cards.length, est, complete: l.complete });
  }
  res.lanes = lanes;
  res.total_est = total;
  res.done_est = done;
  res.overdue = overdue;
  const mm = meta ?? {};
  for (const k of ['start', 'end', 'goal', 'status']) if (Object.prototype.hasOwnProperty.call(mm, k)) res[k] = mm[k];
  const st = typeof mm.start === 'string' ? parseISODate(mm.start) : null;
  const en = typeof mm.end === 'string' ? parseISODate(mm.end) : null;
  if (st != null && en != null && en >= st && en - st < 120 * DAY_MS) {
    const pts: { date: string; remaining: number }[] = [];
    for (let d = st; d <= en; d += DAY_MS) {
      const ds = formatISODate(d);
      let rem = 0;
      for (const c of all) {
        if (c.m.created && goCompare(c.m.created, ds) > 0) continue;
        if (c.m.done && goCompare(c.m.done, ds) <= 0) continue;
        if (c.finished && !c.m.done) continue; // finished without a stamp: done from the start
        rem += cardEst(c.m);
      }
      pts.push({ date: ds, remaining: rem });
    }
    res.burndown = pts;
    const t = parseISODate(today);
    if (t != null) res.days_left = Math.max(0, Math.round((en - t) / DAY_MS) + 1);
  }
  return res;
}

export function planSprintStatus(text: string, raw: unknown, ctx: PlanCtx): Plan {
  argsObj(raw, []);
  const b = needBoard(text, ctx);
  const meta = ctx.inline() ? readFrontmatter(text) : ctx.meta;
  return { edits: [], result: sprintStatus(b, meta, ctx.today()) };
}

const planProjectList: MultiPlanner = (inp, raw, ctx) => {
  argsObj(raw, []);
  const out: Record<string, unknown>[] = [];
  for (const k of Object.keys(inp.notes).sort(goCompare)) {
    const m = noteMeta(inp.notes[k], ctx);
    if (m.lumi === 'project') {
      const e: Record<string, unknown> = { path: k };
      for (const f of ['key', 'title', 'status', 'owner', 'cadence']) if (Object.prototype.hasOwnProperty.call(m, f)) e[f] = m[f];
      out.push(e);
    }
  }
  return { steps: [], result: { projects: out } };
};

const planProjectStatus: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['project']);
  const project = argStr(a, 'project');
  const dir = project.endsWith('/') ? project.slice(0, -1) : project;
  const pm = pathJoin(dir, 'project.md');
  const pmeta = noteMeta(noteOf(inp, pm), ctx);
  const today = ctx.today();
  const res: Record<string, unknown> = { project: pm };
  for (const f of ['key', 'title', 'status']) if (Object.prototype.hasOwnProperty.call(pmeta, f)) res[f] = pmeta[f];
  const bp = pathJoin(dir, 'backlog.md');
  if (Object.prototype.hasOwnProperty.call(inp.notes, bp)) {
    const bb = parseKanban(inp.notes[bp].text);
    res.backlog_cards = bb.lanes.reduce((n, l) => n + l.cards.length, 0);
  }
  const prefix = pathJoin(dir, 'sprints') + '/';
  const keys = Object.keys(inp.notes).filter((k) => k.startsWith(prefix)).sort(goCompare);
  const sprints: Record<string, unknown>[] = [];
  const overdue: Record<string, unknown>[] = [];
  for (const k of keys) {
    const n = inp.notes[k];
    const m = noteMeta(n, ctx);
    const st = sprintStatus(parseKanban(n.text), m, today);
    sprints.push({ path: k, status: m.status ?? null, start: m.start ?? null, end: m.end ?? null, total_est: st.total_est, done_est: st.done_est });
    const s = typeof m.start === 'string' ? m.start : '';
    const en = typeof m.end === 'string' ? m.end : '';
    if (s !== '' && goCompare(s, today) <= 0 && goCompare(today, en) <= 0 && m.status !== 'closed') res.current = k;
    for (const ad of st.overdue as CardAddr[]) overdue.push({ note: k, card: ad });
  }
  res.sprints = sprints;
  res.overdue = overdue;
  return { steps: [], result: res };
};

// ---- card.promote -------------------------------------------------------------

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The card's link to the promoted note in ctx.link_style. */
export function promoteLink(inp: Required<MultiIn>, ctx: PlanCtx, board: string, np: string, title: string): string {
  if (ctx.linkStyle === LinkStyleWiki) {
    const t = new LinkIndex([...linkFiles(inp), np]).shortestWikiTarget(board, np);
    if (t != null) return '[[' + t + ']]';
  }
  return markdownLink(board, np, title, '', false);
}

const planCardPromote: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['board', 'card', 'title', 'folder', 'key', 'template']);
  const board = argStr(a, 'board');
  const addr = decodeCardAddr(a.card);
  const titleArg = argStr(a, 'title');
  const folderArg = argStr(a, 'folder');
  const keyArg = argStr(a, 'key');
  const tplArg = argStr(a, 'template');
  const B = boardOf(inp, board, ctx);
  const b = B.b;
  const c = resolveCard(b, B.c, addr);
  const first = firstLine(b, c);
  const content = first.slice(c.textStart - c.start);
  const toks = parseTokens(content);
  // title: the content without tokens
  let plain = '';
  let last = 0;
  const kept: string[] = [];
  for (const t of toks) {
    plain += content.slice(last, t.start);
    last = t.end;
    if (t.field !== 'id') kept.push(content.slice(t.start, t.end));
  }
  plain += content.slice(last);
  let title = oneLine(titleArg);
  if (title === '') title = fields(plain).join(' ');
  title = promoteTitle(title);
  if (title === '') throw errf(ErrInvalidArgs, 'the card has no title; pass title');
  const root = projectRoot(inp, board);
  let key = keyArg;
  if (key === '' && root !== '') {
    const pp = pathJoin(root, 'project.md');
    if (Object.prototype.hasOwnProperty.call(inp.notes, pp)) {
      const k = noteMeta(inp.notes[pp], ctx).key;
      key = typeof k === 'string' ? k : '';
    }
  }
  // folder: the argument, else the project's notas, else the rule marked
  // promote_target, else the board's folder
  let folder = folderArg.replace(/^\/+|\/+$/g, '');
  if (folder === '') {
    const k = promoteRule(ctx.rules);
    if (root !== '') folder = pathJoin(root, 'notas');
    else if (k >= 0) folder = ruleFolder(ctx.rules[k].folder ?? '');
    else folder = pathDir(board);
  }
  if (folder === '.') folder = '';
  const rule = ctxRule(ctx, folder);
  const tp = promoteTemplate(inp, ctx, tplArg, rule);
  const vars = templateVars(ctx, title, folder);
  vars.task = fields(plain).join(' ');
  let name = title;
  if (key !== '') {
    if (!reProjectKey.test(key)) throw errf(ErrInvalidArgs, `invalid project key "${key}"`);
    const re = new RegExp('(^|/)' + escapeRe(key) + '-(\\d+)(?: [^/]*)?\\.md$');
    let n = 0;
    for (const p of [...inp.paths, ...Object.keys(inp.notes)]) {
      const m = re.exec(p);
      if (m) {
        const v = Number(m[2]);
        if (v > n) n = v;
      }
    }
    name = key + '-' + (n + 1) + ' ' + title;
  } else if (rule && rule.name) name = ruleFileName(rule.name, vars);
  const np = cleanPath(pathJoin(folder, name), '.md');
  if (exists(inp, np)) throw errf(ErrConflict, `${np} exists`);
  let id = cardID(b, c);
  if (id === '') {
    id = B.c.nextBlockID();
    ctx.idn = B.c.idn;
  }
  vars.source = sourceLink(inp, ctx, np, board, agendaNoteTitle(board, noteMeta(B.n, B.c)), id);
  // new note
  const m = metaOf(content);
  const meta: Record<string, unknown> = { title, status: b.lanes[c.lane].title };
  if (m.due) meta.due = m.due;
  if (m.assignees?.length) meta.assignee = m.assignees[0];
  let cont = '';
  const nl = c.text.indexOf('\n');
  if (nl >= 0 && trimSpace(c.text.slice(nl + 1)) !== '') cont = trimRight(c.text.slice(nl + 1), ' \t\n') + '\n';
  const cr = tplCreate({ path: np, kind: 'markdown', tplPath: tp.path, tpl: tp.note, vars, own: meta });
  if (tp.note) cr.extra = cont;
  else {
    cr.fallback = '# ' + title + '\n';
    if (cont !== '') cr.fallback += '\n' + cont;
  }
  const built = buildCreate(cr, ctx);
  const steps = [built.step];
  // the card becomes a link + its tokens + ^id
  const link = promoteLink(inp, ctx, board, np, title);
  let repl = link;
  if (kept.length) repl += ' ' + kept.join(' ');
  repl += ' ^' + id;
  const es: Edit[] = [];
  const e = diffRange(b.text.slice(c.textStart, c.textEnd), repl, c.textStart);
  if (e) es.push(e);
  steps.push({ note: board, text: B.n.text, edits: es });
  const lane = b.lanes[c.lane].title;
  const res: Record<string, unknown> = { note: np, link, card: { id, ...(lane ? { lane } : {}), h: hash(b.text.slice(c.start, c.textStart) + repl), i: c.index } };
  if (tp.path !== '') res.template = tp.path;
  if (built.cursor >= 0) res.cursor = built.cursor;
  return { steps, result: res };
};

export const multiPlanners: Record<string, MultiPlanner> = {
  'board.create': planBoardCreate,
  'canvas.create': planCanvasCreate,
  'card.promote': planCardPromote,
  'note.move': (inp, raw, ctx) => planNoteMove(inp, raw, ctx, kindOfPath),
  'links.convert': planLinksConvert,
  'sprint.create': planSprintCreate,
  'sprint.plan': planSprintPlan,
  'sprint.close': planSprintClose,
  'project.create': planProjectCreate,
  'project.list': planProjectList,
  'project.status': planProjectStatus,
};

