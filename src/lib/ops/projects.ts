// Project management (docs/SPEC-PROJECTS.md), port of go/ops/projects.go:
// milestones, epics and issues over plain markdown + frontmatter, and the
// project-wide reads (project.status, roadmap.read, issue.list). Layout:
//
//	<P>/project.md              lumi: project, key, status, owner, cadence, workflow, start, target
//	<P>/backlog.md              board (Ideias | Pronto | Refinar)
//	<P>/sprints/<name>.md       board, lumi: sprint, start, end, goal, capacity, status
//	<P>/milestones/<name>.md    lumi: milestone, due, status, goal
//	<P>/epicos/<name>.md        lumi: epic, status, milestone (link), owner, color, start, target
//	<P>/notas/<KEY>-<n> <t>.md  lumi: issue, status, assignee, est, due, epic, milestone, priority, labels
//
// An issue's sprint and lane are where its card is (the first card of a
// board whose first line links to the issue). Computed values are never
// written.

import {
  ErrConflict,
  ErrInvalidArgs,
  ErrNotFound,
  argBoolPtr,
  argIntPtr,
  argStr,
  argStrPtr,
  argsObj,
  eolOf,
  errf,
  fields,
  goCompare,
  isoDate,
  oneLine,
  parseISODate,
  trimSpace,
  DAY_MS,
  type PlanCtx,
} from './core.ts';
import { apply, deltaOf, normalize, type Edit } from './edits.ts';
import { cardBody, cardInsertion, cardLines, itemMatch, parseKanban, type Board, type Card, type Lane } from './kanban.ts';
import { addrOf, cardID, checkEdits, decodeCardAddr, decodeLaneRef, firstLine, laneIndexAfter, planCardMove, resolveCard, resolveLane, type CardAddr } from './board.ts';
import { jsNumber, withMeta, type MetaPatch } from './meta.ts';
import { metaOf, rePriority, reUserValue } from './tokens.ts';
import { isTask, scanMarkdown, sectionInsert } from './markdown-ops.ts';
import { LinkIndex, LinkStyleWiki, linkFiles, linkStem, markdownLink, relinkBody, scanLinks } from './links.ts';
import {
  appendIDFirstLine,
  boardOf,
  cardEst,
  cleanPath,
  createStep,
  deleteCards,
  exists,
  insertCards,
  noteCtx,
  noteMeta,
  noteOf,
  pathJoin,
  projectRoot,
  promoteLink,
  reFileUnsafe,
  reProjectKey,
  sprintStatus,
  withBlockID,
  type MultiPlanner,
} from './multi.ts';
import { DEFAULT_STATUS_SET, foldStatus, statusCloses, statusDone, statusIsTask } from './status.ts';
import { cardDone } from './status-ops.ts';
import type { MultiIn, NoteIn, Plan, RawStep } from './plan.ts';

type Inp = Required<MultiIn>;
type Meta = Record<string, unknown>;

/** Folders inside a project (SPEC-PROJECTS §1). */
export const ProjectSprints = 'sprints';
export const ProjectMilestones = 'milestones';
export const ProjectEpics = 'epicos';
export const ProjectIssues = 'notas';

// ---- templates hook ----------------------------------------------------------------

/** SPEC-TEMPLATES rendering for issue.create (the `template` arg and the
 *  issues folder's rule). The templates port registers it; without it a
 *  `template` arg fails and folder rules are not consulted. */
export interface IssueTemplater {
  /** The folder rule's note template for folder, or ''. */
  ruleTemplate(ctx: PlanCtx, folder: string): string;
  /** Renders the template (SPEC-TEMPLATES variables plus {{key}} /
   *  {{project}}): body, its first {{cursor}} (-1 = none) and the
   *  rendered template frontmatter. */
  render(inp: Inp, ctx: PlanCtx, arg: string, o: { title: string; folder: string; key: string; project: string }): { path: string; body: string; cursor: number; meta: Meta };
}

/** Places issue.create's body in the rendered template (SPEC-PROJECTS §3):
 *  at its first {{cursor}}; else at the end of the first section headed
 *  "Descrição" (any level; case and accents ignored); else after it. */
export function issueBody(tpl: string, cursor: number, body: string): string {
  const d = normEOLText(body).replace(/^\n+|\n+$/g, '');
  if (trimSpace(d) === '') return tpl;
  if (cursor >= 0) return tpl.slice(0, cursor) + d + tpl.slice(cursor);
  const ls = scanMarkdown(tpl);
  for (const l of ls) {
    if (l.heading === 0 || l.inFence || foldStatus(l.headingText) !== 'descricao') continue;
    let r: { at: number; pre: string };
    try {
      r = sectionInsert(tpl, ls, l.headingText, false);
    } catch {
      break;
    }
    const eol = eolOf(tpl);
    let ins = r.pre + d + eol;
    const rest = tpl.slice(r.at);
    const lead = rest.replace(/^[ \t]+/, '');
    if (trimSpace(rest) !== '' && !lead.startsWith('\n') && !lead.startsWith('\r\n')) ins += eol;
    return tpl.slice(0, r.at) + ins + rest;
  }
  if (trimSpace(tpl) === '') return d + '\n';
  return tpl.replace(/\n+$/, '') + '\n\n' + d + '\n';
}

function normEOLText(s: string): string {
  return s.replace(/\r\n?/g, '\n');
}

let templater: IssueTemplater | null = null;

export function registerIssueTemplater(t: IssueTemplater | null): void {
  templater = t;
}

export function hasIssueTemplater(): boolean {
  return templater != null;
}

// ---- the project folder -------------------------------------------------------------

interface PmProject {
  dir: string;
  file: string;
  meta: Meta;
  key: string;
  workflow: string[]; // the project's workflow lanes (the last one closes)
  backlog: string;
  sprints: string[];
  milestones: string[];
  epics: string[];
  issues: string[];
  ix: LinkIndex;
}

function pjoin(p: PmProject, ...elem: string[]): string {
  return pathJoin(p.dir, ...elem);
}

function projectDirArg(s: string): string {
  s = trimSpace(s);
  if (s.endsWith('/')) s = s.slice(0, -1);
  if (s === 'project.md') return '';
  if (s.endsWith('/project.md')) s = s.slice(0, -'/project.md'.length);
  if (s === '.') return '';
  return s;
}

const reIssueFile = /^([A-Z][A-Z0-9]{1,9})-(\d+)(?: [^/]*)?\.md$/;

function baseOf(p: string): string {
  const i = p.lastIndexOf('/');
  return i >= 0 ? p.slice(i + 1) : p;
}

export function issueKeyOf(p: string): string {
  const m = reIssueFile.exec(baseOf(p));
  return m ? m[1] + '-' + m[2] : '';
}

function issueNumber(p: string): number {
  const m = reIssueFile.exec(baseOf(p));
  return m ? Number(m[2]) : 0;
}

function loadProject(inp: Inp, arg: string, ctx: PlanCtx): PmProject {
  const dir = projectDirArg(arg);
  const file = dir === '' ? 'project.md' : pathJoin(dir, 'project.md');
  if (!Object.prototype.hasOwnProperty.call(inp.notes, file)) throw errf(ErrNotFound, `${file} not found`);
  const meta = noteMeta(inp.notes[file], ctx);
  const lumi = typeof meta.lumi === 'string' ? meta.lumi : '';
  if (lumi !== '' && lumi !== 'project') throw errf(ErrInvalidArgs, `${file} is not a project (lumi: ${lumi})`);
  const key = typeof meta.key === 'string' ? meta.key : '';
  const workflow = stringList(meta.workflow);
  const p: PmProject = { dir, file, meta, key, workflow, backlog: '', sprints: [], milestones: [], epics: [], issues: [], ix: new LinkIndex(linkFiles(inp)) };
  const prefix = dir !== '' ? dir + '/' : '';
  for (const k of Object.keys(inp.notes).sort(goCompare)) {
    if (!k.startsWith(prefix) || !k.endsWith('.md')) continue;
    const rel = k.slice(prefix.length);
    const cut = rel.indexOf('/');
    const nested = cut >= 0;
    const top = nested ? rel.slice(0, cut) : rel;
    const rest = nested ? rel.slice(cut + 1) : '';
    if (!nested && rel === 'backlog.md') p.backlog = k;
    else if (nested && top === ProjectSprints && !rest.includes('/')) p.sprints.push(k);
    else if (nested && top === ProjectMilestones && !rest.includes('/')) p.milestones.push(k);
    else if (nested && top === ProjectEpics && !rest.includes('/')) p.epics.push(k);
    else if (rel === 'project.md') {
      /* the project itself */
    } else {
      const m = noteMeta(inp.notes[k], ctx);
      const kk = issueKeyOf(k);
      if (m.lumi === 'issue' || (top === ProjectIssues && nested && key !== '' && kk !== '' && kk.startsWith(key + '-'))) p.issues.push(k);
    }
  }
  return p;
}

function nextIssueNumber(inp: Inp, key: string): number {
  const re = new RegExp('(^|/)' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-(\\d+)(?: [^/]*)?\\.md$');
  let n = 0;
  for (const p of [...inp.paths, ...Object.keys(inp.notes)]) {
    const m = re.exec(p);
    if (m) {
      const v = Number(m[2]);
      if (v > n) n = v;
    }
  }
  return n + 1;
}

export function stringList(v: unknown): string[] {
  if (Array.isArray(v)) {
    const out: string[] = [];
    for (const e of v) if (typeof e === 'string' && trimSpace(e) !== '') out.push(trimSpace(e));
    return out;
  }
  if (typeof v === 'string' && trimSpace(v) !== '') return [trimSpace(v)];
  return [];
}

export function metaString(m: Meta, k: string): string {
  const v = m[k];
  if (typeof v === 'string') return trimSpace(v);
  if (typeof v === 'number') return jsNumber(v);
  return '';
}

function parseFloatStrict(s: string): number | null {
  const t = trimSpace(s);
  if (t === '' || !/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t)) return null;
  return Number(t);
}

export function metaNumber(m: Meta, k: string): number | null {
  const v = m[k];
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return parseFloatStrict(v);
  return null;
}

export function pmTitle(p: string, meta: Meta): string {
  const t = metaString(meta, 'title');
  return t !== '' ? t : linkStem(p);
}

function metaOfPath(inp: Inp, p: string, ctx: PlanCtx): Meta {
  const n: NoteIn | undefined = Object.prototype.hasOwnProperty.call(inp.notes, p) ? inp.notes[p] : undefined;
  return n ? noteMeta(n, ctx) : {};
}

export const reRefMD = /^!?\[([^\]]*)\]\((.*)\)$/;
export const reRefWiki = /^!?\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]$/;

/** Resolves a frontmatter reference written in the note at from. */
function resolveRef(p: PmProject, inp: Inp, ctx: PlanCtx, from: string, v: string, candidates: string[]): string {
  v = trimSpace(v);
  if (v === '') return '';
  let m = reRefMD.exec(v);
  if (m) return p.ix.resolveMarkdown(from, m[2]) ?? '';
  m = reRefWiki.exec(v);
  if (m) return p.ix.resolve(from, m[1])?.path ?? '';
  const lv = (v.endsWith('.md') ? v.slice(0, -3) : v).toLowerCase();
  for (const c of candidates) {
    if ((c.endsWith('.md') ? c.slice(0, -3) : c).toLowerCase() === lv || linkStem(c).toLowerCase() === lv) return c;
  }
  for (const c of candidates) if (pmTitle(c, metaOfPath(inp, c, ctx)).toLowerCase() === lv) return c;
  return '';
}

// ---- the model ---------------------------------------------------------------------

interface PmCard {
  board: string;
  lane: string;
  addr: CardAddr;
  done: boolean;
  card: Card;
  b: Board;
}

interface PmIssue {
  path: string;
  key: string;
  title: string;
  status: string;
  meta: Meta;
  est: number;
  done: boolean;
  epic: string;
  milestone: string;
  card: PmCard | null;
}

interface PmModel {
  p: PmProject;
  ctx: PlanCtx;
  today: string;
  issues: PmIssue[];
  byPath: Map<string, PmIssue>;
  boards: Map<string, Board>;
  bmeta: Map<string, Meta>;
  cardEst: Map<Card, number>;
}

function buildModel(inp: Inp, p: PmProject, ctx: PlanCtx): PmModel {
  const m: PmModel = { p, ctx, today: ctx.today(), issues: [], byPath: new Map(), boards: new Map(), bmeta: new Map(), cardEst: new Map() };
  for (const ip of p.issues) {
    const meta = noteMeta(inp.notes[ip], ctx);
    const is: PmIssue = { path: ip, key: issueKeyOf(ip), title: pmTitle(ip, meta), status: metaString(meta, 'status'), meta, est: 1, done: false, epic: '', milestone: '', card: null };
    const e = metaNumber(meta, 'est');
    if (e != null) is.est = e;
    is.epic = resolveRef(p, inp, ctx, ip, metaString(meta, 'epic'), p.epics);
    is.milestone = resolveRef(p, inp, ctx, ip, metaString(meta, 'milestone'), p.milestones);
    m.issues.push(is);
    m.byPath.set(ip, is);
  }
  const boards: string[] = [];
  if (p.backlog !== '') boards.push(p.backlog);
  boards.push(...p.sprints);
  for (const bp of boards) {
    const n = inp.notes[bp];
    const b = parseKanban(n.text);
    m.boards.set(bp, b);
    m.bmeta.set(bp, noteMeta(n, ctx));
    for (const l of b.lanes) {
      for (const c of l.cards) {
        let est = cardEst(metaOf(firstLine(b, c)));
        const is = issueOfCard(m, bp, b, c);
        if (is) {
          est = is.est;
          is.card = { board: bp, lane: l.title, addr: addrOf(b, c), done: l.complete || cardDone(ctx, c), card: c, b };
        }
        m.cardEst.set(c, est);
      }
    }
  }
  for (const is of m.issues) is.done = statusCloses(is.status, p.workflow) || (is.card != null && is.card.done);
  return m;
}

function issueOfCard(m: PmModel, board: string, b: Board, c: Card): PmIssue | null {
  if (!m.byPath.size) return null;
  for (const l of scanLinks(firstLine(b, c), 0)) {
    const target = l.wiki ? (m.p.ix.resolve(board, l.target)?.path ?? '') : (m.p.ix.resolveMarkdown(board, l.dest) ?? '');
    const is = m.byPath.get(target);
    if (is) return is;
  }
  return null;
}

export function percent(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.floor((done * 100) / total);
}

export function round2(f: number): number {
  return Math.round(f * 100) / 100;
}

function progress(is: PmIssue[]): Record<string, number> {
  let n = 0;
  let d = 0;
  let est = 0;
  let dest = 0;
  for (const x of is) {
    n++;
    est += x.est;
    if (x.done) {
      d++;
      dest += x.est;
    }
  }
  return { issues: n, done: d, est, done_est: dest, percent: percent(dest, est) };
}

function stateOf(m: PmModel, status: string, due: string): string {
  if (statusCloses(status, m.p.workflow)) return 'concluído';
  if (due !== '' && goCompare(due, m.today) < 0) return 'atrasado';
  return 'aberto';
}

function milestoneIssues(m: PmModel, inp: Inp, ms: string): PmIssue[] {
  const epicMs = new Map<string, string>();
  for (const ep of m.p.epics) epicMs.set(ep, resolveRef(m.p, inp, m.ctx, ep, metaString(noteMeta(inp.notes[ep], m.ctx), 'milestone'), m.p.milestones));
  return m.issues.filter((is) => is.milestone === ms || (is.milestone === '' && is.epic !== '' && epicMs.get(is.epic) === ms));
}

function milestoneView(m: PmModel, inp: Inp, ms: string): Meta {
  const n = inp.notes[ms];
  const meta = noteMeta(n, m.ctx);
  let status = metaString(meta, 'status');
  if (status === '') status = 'aberto';
  const due = metaString(meta, 'due');
  const v: Meta = { path: ms, title: pmTitle(ms, meta), status, state: stateOf(m, status, due) };
  if (due !== '') v.due = due;
  const g = metaString(meta, 'goal');
  if (g !== '') v.goal = g;
  const pr: Record<string, number> = progress(milestoneIssues(m, inp, ms));
  let tasks = 0;
  let tdone = 0;
  for (const l of scanMarkdown(n.text)) {
    if (!isTask(l)) continue;
    const st = m.ctx.statuses().of(l.status);
    if (!statusIsTask(st)) continue;
    tasks++;
    if (statusDone(st)) tdone++;
  }
  pr.tasks = tasks;
  pr.tasks_done = tdone;
  if (pr.issues === 0 && tasks > 0) pr.percent = percent(tdone, tasks);
  Object.assign(v, pr);
  return v;
}

function epicView(m: PmModel, inp: Inp, ep: string): Meta {
  const meta = noteMeta(inp.notes[ep], m.ctx);
  let status = metaString(meta, 'status');
  if (status === '') status = 'aberto';
  const target = metaString(meta, 'target');
  const v: Meta = { path: ep, title: pmTitle(ep, meta), status, state: stateOf(m, status, target) };
  for (const k of ['owner', 'color', 'start', 'target']) {
    const s = metaString(meta, k);
    if (s !== '') v[k] = s;
  }
  const ms = resolveRef(m.p, inp, m.ctx, ep, metaString(meta, 'milestone'), m.p.milestones);
  if (ms !== '') v.milestone = ms;
  Object.assign(v, progress(m.issues.filter((is) => is.epic === ep)));
  return v;
}

function issueView(is: PmIssue): Meta {
  const v: Meta = { path: is.path, title: is.title, done: is.done, est: is.est };
  if (is.key !== '') v.key = is.key;
  if (is.status !== '') v.status = is.status;
  for (const k of ['assignee', 'due', 'priority']) {
    const s = metaString(is.meta, k);
    if (s !== '') v[k] = s;
  }
  const ls = stringList(is.meta.labels);
  if (ls.length) v.labels = ls;
  if (is.epic !== '') v.epic = is.epic;
  if (is.milestone !== '') v.milestone = is.milestone;
  if (is.card) {
    v.board = is.card.board;
    v.lane = is.card.lane;
    if (is.card.board.includes('/' + ProjectSprints + '/') || is.card.board.startsWith(ProjectSprints + '/')) v.sprint = is.card.board;
  }
  return v;
}

/** Σ est of a sprint's cards, the finished ones, and those added after start. */
function sprintSums(m: PmModel, sp: string): { total: number; done: number; added: number } {
  const b = m.boards.get(sp)!;
  const start = metaString(m.bmeta.get(sp) ?? {}, 'start');
  let total = 0;
  let done = 0;
  let added = 0;
  for (const l of b.lanes) {
    for (const c of l.cards) {
      const e = m.cardEst.get(c) ?? 1;
      total += e;
      if (l.complete || cardDone(m.ctx, c)) done += e;
      const cr = metaOf(firstLine(b, c)).created;
      if (cr && start !== '' && goCompare(cr, start) > 0) added += e;
    }
  }
  return { total, done, added };
}

const sprintName = (p: string): string => linkStem(p);

// ---- project.status -----------------------------------------------------------------

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

const planProjectStatus: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['project', 'velocity']);
  const project = argStr(a, 'project');
  const vel = argIntPtr(a, 'velocity');
  let nv = 3;
  if (vel !== undefined) {
    if (vel < 1 || vel > 26) throw errf(ErrInvalidArgs, 'velocity counts 1 to 26 sprints');
    nv = vel;
  }
  const p = loadProject(inp, project, ctx);
  const m = buildModel(inp, p, ctx);
  const today = m.today;
  const res: Meta = { project: p.file };
  for (const f of ['key', 'title', 'status']) if (has(p.meta, f)) res[f] = p.meta[f];
  if (p.backlog !== '') res.backlog_cards = m.boards.get(p.backlog)!.lanes.reduce((n, l) => n + l.cards.length, 0);
  const sprints: Meta[] = [];
  const overdue: Meta[] = [];
  const closed: { path: string; end: string; done: number }[] = [];
  for (const k of p.sprints) {
    const meta = m.bmeta.get(k) ?? {};
    const st = sprintStatus(m.boards.get(k)!, meta, today, ctx);
    const { total, done, added } = sprintSums(m, k);
    sprints.push({ path: k, status: meta.status ?? null, start: meta.start ?? null, end: meta.end ?? null, total_est: total, done_est: done });
    const s = metaString(meta, 'start');
    const en = metaString(meta, 'end');
    if (s !== '' && goCompare(s, today) <= 0 && goCompare(today, en) <= 0 && meta.status !== 'closed') {
      res.current = k;
      res.health = sprintHealth(k, s, en, today, total, done, added);
    }
    if (meta.status === 'closed') closed.push({ path: k, end: en, done });
    for (const ad of st.overdue as CardAddr[]) overdue.push({ note: k, card: ad });
  }
  res.sprints = sprints;
  res.overdue = overdue;
  closed.sort((x, y) => (x.end !== y.end ? goCompare(x.end, y.end) : goCompare(x.path, y.path)));
  const last = closed.length > nv ? closed.slice(closed.length - nv) : closed;
  let sum = 0;
  const vs = last.map((c) => {
    sum += c.done;
    return { path: c.path, name: sprintName(c.path), done_est: c.done };
  });
  res.velocity = { sprints: vs, average: last.length ? round2(sum / last.length) : 0 };
  const ms = p.milestones.map((x) => milestoneView(m, inp, x));
  sortByDate(ms, 'due');
  res.milestones = ms;
  res.epics = p.epics.map((x) => epicView(m, inp, x));
  let open = 0;
  let done = 0;
  for (const is of m.issues) {
    if (is.done) done++;
    else open++;
  }
  res.issues = { total: m.issues.length, open, closed: done };
  const recent = [...m.issues].sort((x, y) => {
    const nx = issueNumber(x.path);
    const ny = issueNumber(y.path);
    if (nx !== ny) return ny - nx;
    return goCompare(x.path, y.path);
  });
  res.recent_issues = recent.slice(0, 10).map(issueView);
  return { steps: [], result: res };
};

function sprintHealth(sp: string, start: string, end: string, today: string, total: number, done: number, added: number): Meta {
  const h: Meta = { sprint: sp, total_est: total, done_est: done, scope_added: added };
  const st = parseISODate(start);
  const en = parseISODate(end);
  const td = parseISODate(today);
  if (st == null || en == null || td == null || en < st) return h;
  const days = Math.trunc((en - st) / DAY_MS) + 1;
  let elapsed = Math.trunc((td - st) / DAY_MS) + 1;
  elapsed = Math.max(0, Math.min(days, elapsed));
  const expected = round2((total * elapsed) / days);
  h.days = days;
  h.elapsed = elapsed;
  h.days_left = days - elapsed;
  h.expected_est = expected;
  if (done >= expected - 0.1 * total) h.state = 'on_track';
  else if (done >= expected - 0.25 * total) h.state = 'at_risk';
  else h.state = 'behind';
  return h;
}

/** Sorts views by a date field (undated last), then path. Stable. */
function sortByDate(vs: Meta[], k: string): void {
  vs.sort((x, y) => {
    const a = typeof x[k] === 'string' ? (x[k] as string) : '';
    const b = typeof y[k] === 'string' ? (y[k] as string) : '';
    if ((a === '') !== (b === '')) return a !== '' ? -1 : 1;
    if (a !== b) return goCompare(a, b);
    return goCompare(x.path as string, y.path as string);
  });
}

// ---- roadmap.read -------------------------------------------------------------------

const planRoadmapRead: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['project']);
  const p = loadProject(inp, argStr(a, 'project'), ctx);
  const m = buildModel(inp, p, ctx);
  const res: Meta = { project: p.file, today: m.today };
  for (const f of ['key', 'title', 'start', 'target']) {
    const s = metaString(p.meta, f);
    if (s !== '') res[f] = s;
  }
  const dates: string[] = [];
  const note = (s: string) => {
    if (isoDate(s)) dates.push(s);
  };
  note(metaString(p.meta, 'start'));
  note(metaString(p.meta, 'target'));
  const sps: Meta[] = [];
  for (const k of p.sprints) {
    const meta = m.bmeta.get(k) ?? {};
    const s = metaString(meta, 'start');
    const en = metaString(meta, 'end');
    const v: Meta = { path: k, name: sprintName(k) };
    const opt: [string, string][] = [['start', s], ['end', en], ['status', metaString(meta, 'status')], ['goal', metaString(meta, 'goal')]];
    for (const [kk, x] of opt) if (x !== '') v[kk] = x;
    const { total, done } = sprintSums(m, k);
    v.total_est = total;
    v.done_est = done;
    if (s !== '' && goCompare(s, m.today) <= 0 && goCompare(m.today, en) <= 0 && metaString(meta, 'status') !== 'closed') v.current = true;
    note(s);
    note(en);
    sps.push(v);
  }
  sortByDate(sps, 'start');
  res.sprints = sps;
  const ms: Meta[] = [];
  for (const x of p.milestones) {
    const v = milestoneView(m, inp, x);
    note(metaString(v, 'due'));
    ms.push(v);
  }
  sortByDate(ms, 'due');
  res.milestones = ms;
  const eps: Meta[] = [];
  for (const x of p.epics) {
    const v = epicView(m, inp, x);
    note(metaString(v, 'start'));
    note(metaString(v, 'target'));
    eps.push(v);
  }
  sortByDate(eps, 'start');
  res.epics = eps;
  if (dates.length) {
    dates.sort(goCompare);
    res.from = dates[0];
    res.to = dates[dates.length - 1];
  }
  return { steps: [], result: res };
};

// ---- creates --------------------------------------------------------------------------

export const reColor = /^(#[0-9a-fA-F]{6}|[1-6]|[a-z][a-z0-9-]{0,31})$/;

/** A title fit for a file name (card.promote's rule). */
function safeName(s: string): string {
  let t = trimSpace(oneLine(s).replace(reFileUnsafe, ' '));
  t = fields(t).join(' ');
  const r = Array.from(t);
  if (r.length > 80) t = trimSpace(r.slice(0, 80).join(''));
  return t;
}

function optDate(name: string, v: string): void {
  if (v !== '' && !isoDate(v)) throw errf(ErrInvalidArgs, `${name} must be YYYY-MM-DD`);
}

/** A link from note `from` to `target` in ctx.link_style. */
function refLink(inp: Inp, ctx: PlanCtx, from: string, target: string): string {
  const title = pmTitle(target, metaOfPath(inp, target, ctx));
  if (ctx.linkStyle === LinkStyleWiki) {
    const t = new LinkIndex(linkFiles(inp)).shortestWikiTarget(from, target);
    if (t != null) return '[[' + t + ']]';
  }
  return markdownLink(from, target, title, '', false);
}

function bodyWith(title: string, desc: string): string {
  let body = '# ' + title + '\n';
  const d = trimSpace(desc.replace(/\r\n/g, '\n').replace(/\r/g, '\n'));
  if (d !== '') body += '\n' + d + '\n';
  return body;
}

const planMilestoneCreate: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['project', 'name', 'due', 'goal', 'description']);
  const nameArg = argStr(a, 'name');
  const due = argStr(a, 'due');
  const goal = argStr(a, 'goal');
  const desc = argStr(a, 'description');
  const p = loadProject(inp, argStr(a, 'project'), ctx);
  const name = safeName(nameArg);
  if (name === '') throw errf(ErrInvalidArgs, 'name is empty');
  optDate('due', due);
  const np = cleanPath(pjoin(p, ProjectMilestones, name), '.md');
  if (exists(inp, np)) throw errf(ErrConflict, `${np} exists`);
  const meta: Meta = { lumi: 'milestone', title: oneLine(nameArg), status: 'aberto' };
  if (due !== '') meta.due = due;
  const g = oneLine(goal);
  if (g !== '') meta.goal = g;
  return { steps: [createStep(np, 'markdown', bodyWith(oneLine(nameArg), desc), meta, ctx)], result: { path: np } };
};

const planEpicCreate: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['project', 'name', 'milestone', 'owner', 'color', 'start', 'target', 'description']);
  const nameArg = argStr(a, 'name');
  const milestone = argStr(a, 'milestone');
  const owner = argStr(a, 'owner');
  const color = argStr(a, 'color');
  const start = argStr(a, 'start');
  const target = argStr(a, 'target');
  const desc = argStr(a, 'description');
  const p = loadProject(inp, argStr(a, 'project'), ctx);
  const name = safeName(nameArg);
  if (name === '') throw errf(ErrInvalidArgs, 'name is empty');
  optDate('start', start);
  optDate('target', target);
  if (start !== '' && target !== '' && goCompare(target, start) < 0) throw errf(ErrInvalidArgs, 'target is before start');
  if (color !== '' && !reColor.test(color)) throw errf(ErrInvalidArgs, 'color is #rrggbb, 1-6 or a theme token');
  const np = cleanPath(pjoin(p, ProjectEpics, name), '.md');
  if (exists(inp, np)) throw errf(ErrConflict, `${np} exists`);
  const meta: Meta = { lumi: 'epic', title: oneLine(nameArg), status: 'aberto' };
  if (milestone !== '') {
    const ms = resolveRef(p, inp, ctx, np, milestone, p.milestones);
    if (ms === '') throw errf(ErrNotFound, `milestone ${JSON.stringify(milestone)} not found in ${p.file}`);
    meta.milestone = refLink(inp, ctx, np, ms);
  }
  let ow = oneLine(owner);
  if (ow.startsWith('@')) ow = ow.slice(1);
  const opt: [string, string][] = [['owner', ow], ['color', color], ['start', start], ['target', target]];
  for (const [k, v] of opt) if (v !== '') meta[k] = v;
  return { steps: [createStep(np, 'markdown', bodyWith(oneLine(nameArg), desc), meta, ctx)], result: { path: np } };
};

/** Validates an issue field of issue.create / issue.set and returns the
 *  frontmatter value (null = unset). */
function issueField(inp: Inp, ctx: PlanCtx, p: PmProject, from: string, field: string, v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (field === 'est') {
    let f: number;
    if (typeof v === 'number') f = v;
    else if (typeof v === 'string') {
      const x = parseFloatStrict(v);
      if (x == null) throw errf(ErrInvalidArgs, 'est must be a number');
      f = x;
    } else throw errf(ErrInvalidArgs, 'est must be a number');
    if (f < 0 || f > 1000 || Number.isNaN(f)) throw errf(ErrInvalidArgs, 'est must be between 0 and 1000');
    return f;
  }
  if (field === 'labels' || field === 'tags') {
    const out: string[] = [];
    const clean = (s: string) => {
      let t = trimSpace(s);
      if (t.startsWith('#')) t = t.slice(1);
      return trimSpace(t);
    };
    if (typeof v === 'string') {
      for (const s of v.split(',')) {
        const t = clean(s);
        if (t !== '') out.push(t);
      }
    } else if (Array.isArray(v)) {
      for (const e of v) {
        if (typeof e !== 'string') throw errf(ErrInvalidArgs, `${field} are strings`);
        const t = clean(e);
        if (t !== '') out.push(t);
      }
    } else throw errf(ErrInvalidArgs, `${field} is a list of strings`);
    return out.length ? out : null;
  }
  let s: string;
  if (typeof v === 'string') s = trimSpace(oneLine(v));
  else if (typeof v === 'number') s = jsNumber(v);
  else throw errf(ErrInvalidArgs, `${field} must be a string`);
  if (s === '') return null;
  switch (field) {
    case 'due':
    case 'start':
    case 'target':
      if (!isoDate(s)) throw errf(ErrInvalidArgs, `${field} must be YYYY-MM-DD`);
      break;
    case 'priority':
      if (!rePriority.test(s)) throw errf(ErrInvalidArgs, 'priority must be p1, p2 or p3');
      break;
    case 'assignee':
      if (s.startsWith('@')) s = s.slice(1);
      if (!reUserValue.test(s)) throw errf(ErrInvalidArgs, `invalid assignee ${JSON.stringify(s)}`);
      break;
    case 'epic':
    case 'milestone': {
      const t = resolveRef(p, inp, ctx, from, s, field === 'milestone' ? p.milestones : p.epics);
      if (t === '') throw errf(ErrNotFound, `${field} ${JSON.stringify(s)} not found in ${p.file}`);
      return refLink(inp, ctx, from, t);
    }
  }
  return s;
}

const issueSetFields = new Set(['title', 'status', 'assignee', 'est', 'due', 'start', 'target', 'priority', 'labels', 'tags', 'epic', 'milestone', 'sprint']);

/** One of the project's boards: the backlog (its path, "backlog" or
 *  "backlog.md") or a sprint (findSprint). */
function findBoard(p: PmProject, inp: Inp, ctx: PlanCtx, v: string): string {
  v = trimSpace(v);
  if (p.backlog !== '' && (v === p.backlog || v === p.backlog.replace(/\.md$/, '') || v === 'backlog' || v === 'backlog.md')) return p.backlog;
  const s = findSprint(p, inp, ctx, v);
  if (s !== '') return s;
  // a sprint name a client completed into a path ("S1" → "S1.md")
  const t = v.replace(/\.md$/, '');
  if (t !== v && !t.includes('/')) return findSprint(p, inp, ctx, t);
  return '';
}

/** Plans inserting one card body at index of lane. */
function insertCardAt(b: Board, lane: Lane, index: number, body: string): Edit {
  const ins = cardInsertion(b, lane, index, null);
  return { from: ins.at, to: ins.at, insert: ins.before + body + ins.after };
}

function findSprint(p: PmProject, inp: Inp, ctx: PlanCtx, v: string): string {
  v = trimSpace(v);
  for (const s of p.sprints) if (s === v || s.replace(/\.md$/, '') === v || sprintName(s) === v) return s;
  return resolveRef(p, inp, ctx, p.file, v, p.sprints);
}

const planIssueCreate: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['project', 'title', 'status', 'assignee', 'est', 'due', 'start', 'target', 'priority', 'labels', 'epic', 'milestone', 'sprint', 'board', 'lane', 'index', 'body', 'card', 'template', 'folder']);
  const titleArg = argStr(a, 'title');
  const statusArg = argStr(a, 'status');
  const sprintArg = argStr(a, 'sprint');
  const boardArg = argStr(a, 'board');
  const laneArg = argStr(a, 'lane');
  const indexArg = argIntPtr(a, 'index');
  const bodyArg = argStr(a, 'body');
  const cardArg = argBoolPtr(a, 'card');
  const templateArg = argStr(a, 'template');
  const folderArg = argStrPtr(a, 'folder');
  const strs: Record<string, string> = {};
  for (const k of ['assignee', 'due', 'start', 'target', 'priority', 'epic', 'milestone']) strs[k] = argStr(a, k);
  const p = loadProject(inp, argStr(a, 'project'), ctx);
  if (!reProjectKey.test(p.key)) throw errf(ErrInvalidArgs, `${p.file} has no valid key`);
  const title = safeName(titleArg);
  if (title === '') throw errf(ErrInvalidArgs, 'title is empty');
  const key = p.key + '-' + nextIssueNumber(inp, p.key);
  const folder = folderArg !== undefined ? folderArg.replace(/^\/+|\/+$/g, '') : pjoin(p, ProjectIssues);
  const np = cleanPath(pathJoin(folder, key + ' ' + title), '.md');
  if (exists(inp, np)) throw errf(ErrConflict, `${np} exists`);
  const withCard = cardArg === undefined || cardArg;
  let board = p.backlog;
  if (sprintArg !== '' && boardArg !== '') throw errf(ErrInvalidArgs, 'pass sprint or board, not both');
  if (indexArg !== undefined && indexArg < 0) throw errf(ErrInvalidArgs, 'index must be ≥ 0');
  if (sprintArg !== '') {
    board = findSprint(p, inp, ctx, sprintArg);
    if (board === '') throw errf(ErrNotFound, `sprint ${JSON.stringify(sprintArg)} not found in ${p.file}`);
  }
  if (boardArg !== '') {
    board = findBoard(p, inp, ctx, boardArg);
    if (board === '') throw errf(ErrNotFound, `board ${JSON.stringify(boardArg)} is not the backlog or a sprint of ${p.file}`);
  }
  let b: Board | null = null;
  let lane: Lane | null = null;
  if (withCard) {
    if (board === '') throw errf(ErrNotFound, `${p.file} has no backlog.md; pass card: false or sprint`);
    const bn = inp.notes[board];
    b = parseKanban(bn.text);
    if (!b.lanes.length) throw errf(ErrInvalidArgs, `${board} has no lanes`);
    lane = b.lanes[0];
    if (laneArg !== '') lane = resolveLane(b, noteCtx(ctx, board, bn), { title: laneArg });
  }
  let status = oneLine(statusArg);
  if (status === '') status = lane ? lane.title : 'A fazer';
  const meta: Meta = { lumi: 'issue', title: oneLine(titleArg), status };
  const flds: [string, unknown][] = [['assignee', strs.assignee], ['due', strs.due], ['start', strs.start], ['target', strs.target], ['priority', strs.priority], ['epic', strs.epic], ['milestone', strs.milestone]];
  if (a.est != null) flds.push(['est', a.est]);
  if (a.labels != null) flds.push(['labels', a.labels]);
  for (const [k, v] of flds) {
    if (v === '') continue;
    const x = issueField(inp, ctx, p, np, k, v);
    if (x != null) meta[k] = x;
  }
  let body = bodyWith(oneLine(titleArg), bodyArg);
  // The template (SPEC-TEMPLATES): the `template` arg, else the folder
  // rule of the issues folder (through the registered templater).
  let tplArg = templateArg;
  let ruleTpl = false;
  if (tplArg === '' && templater) {
    const rt = templater.ruleTemplate(ctx, folder);
    if (rt !== '') {
      tplArg = rt;
      ruleTpl = true;
    }
  }
  let tplPath = '';
  if (tplArg !== '') {
    if (!templater) throw errf(ErrInvalidArgs, 'templates are not available in this client');
    const r = templater.render(inp, ctx, tplArg, { title: oneLine(titleArg), folder, key, project: pmTitle(p.file, p.meta) });
    body = issueBody(r.body, r.cursor, bodyArg);
    for (const [k, v] of Object.entries(r.meta)) if (!has(meta, k)) meta[k] = v;
    tplPath = r.path;
  }
  const steps: RawStep[] = [createStep(np, 'markdown', body, meta, ctx)];
  const res: Meta = { path: np, key };
  if (tplPath !== '') {
    res.template = tplPath;
    if (ruleTpl) res.rule = folder;
  }
  if (withCard && b && lane) {
    const bn = inp.notes[board];
    const bctx = noteCtx(ctx, board, bn);
    bctx.idn = ctx.idn;
    const id = bctx.nextBlockID();
    ctx.idn = bctx.idn;
    const line = promoteLink(inp, ctx, board, np, key + ' ' + title) + ' ^' + id;
    let at = lane.cards.length;
    if (indexArg !== undefined) at = Math.min(indexArg, at);
    const ins = insertCardAt(b, lane, at, cardLines(line, false, b.marker, b.indent, b.eol));
    steps.push({ note: board, text: bn.text, edits: [ins] });
    const after = parseKanban(apply(bn.text, [ins]));
    for (const l of after.lanes) if (l.index === lane.index && at < l.cards.length) res.card = addrOf(after, l.cards[at]);
    res.board = board;
  }
  return { steps, result: res };
};

// ---- issue.set ------------------------------------------------------------------------

const eqFold = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const planIssueSet: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['issue', 'field', 'value']);
  const issue = argStr(a, 'issue');
  const field = argStr(a, 'field');
  const value = a.value;
  if (!issueSetFields.has(field)) throw errf(ErrInvalidArgs, `field ${JSON.stringify(field)} cannot be set on an issue`);
  let ip = trimSpace(issue);
  if (!ip.endsWith('.md')) ip += '.md';
  const n = noteOf(inp, ip);
  const root = projectRoot(inp, ip);
  if (root === '') throw errf(ErrInvalidArgs, `${ip} is not inside a project`);
  const p = loadProject(inp, root, ctx);
  if (!p.issues.includes(ip)) p.issues.push(ip);
  const m = buildModel(inp, p, ctx);
  const is = m.byPath.get(ip)!;
  const ictx = noteCtx(ctx, ip, n);
  const cur = noteMeta(n, ictx);
  const patchSet: Meta = {};
  const patchUnset: string[] = [];
  const res: Meta = { issue: ip, field };
  const before: RawStep[] = [];
  const after: RawStep[] = [];
  const setMeta = (k: string, v: unknown) => {
    if (v == null) {
      if (has(cur, k)) patchUnset.push(k);
      return;
    }
    if (JSON.stringify(cur[k] ?? null) !== JSON.stringify(v)) patchSet[k] = v;
  };
  switch (field) {
    case 'title': {
      const s = typeof value === 'string' ? value : '';
      if (oneLine(s) === '') throw errf(ErrInvalidArgs, 'title is empty');
      setMeta('title', oneLine(s));
      break;
    }
    case 'status': {
      if (typeof value !== 'string' || oneLine(value) === '') throw errf(ErrInvalidArgs, 'status is a non-empty string');
      let s = oneLine(value);
      const c = is.card;
      if (c) {
        for (const l of c.b.lanes) {
          if (eqFold(l.title, s)) s = l.title;
          if (eqFold(l.title, s) && l.title !== c.lane) {
            const bn = inp.notes[c.board];
            const plan: Plan = planCardMove(bn.text, { card: c.addr, to_lane: { title: l.title, i: l.index } }, noteCtx(ctx, c.board, bn));
            after.push({ note: c.board, text: bn.text, edits: plan.edits });
            const r = plan.result as Meta | undefined;
            if (r) res.card = r.card;
            res.board = c.board;
            break;
          }
        }
      }
      setMeta('status', s);
      break;
    }
    case 'sprint': {
      let target = p.backlog;
      if (value != null) {
        const s = typeof value === 'string' ? value : '';
        target = findSprint(p, inp, ctx, s);
        if (target === '') throw errf(ErrNotFound, `sprint ${String(value)} not found in ${p.file}`);
      }
      if (target === '') throw errf(ErrNotFound, `${p.file} has no backlog.md`);
      res.board = target;
      if (is.card && is.card.board === target) break; // already there
      const tn = inp.notes[target];
      const tb = m.boards.get(target)!;
      if (!tb.lanes.length) throw errf(ErrInvalidArgs, `${target} has no lanes`);
      let body: string;
      if (is.card) {
        body = withBlockID(is.card.b, is.card.card, ctx);
        body = relinkBody(p.ix, body, is.card.board, target);
        const fixed = stripStatusForLane(body);
        if (fixed !== '') body = fixed;
      } else {
        const id = ctx.nextBlockID();
        body = cardLines(promoteLink(inp, ctx, target, ip, linkLabel(is)) + ' ^' + id, false, tb.marker, tb.indent, tb.eol);
      }
      const ins = insertCards(tb, tb.lanes[0], [body]);
      before.push({ note: target, text: tn.text, edits: [ins] });
      setMeta('status', tb.lanes[0].title);
      if (is.card) {
        const sn = inp.notes[is.card.board];
        after.push({ note: is.card.board, text: sn.text, edits: deleteCards(is.card.b, [is.card.card]) });
      }
      const na = parseKanban(apply(tn.text, [ins]));
      const l0 = na.lanes[0];
      if (l0.cards.length) res.card = addrOf(na, l0.cards[l0.cards.length - 1]);
      break;
    }
    default:
      setMeta(field, issueField(inp, ctx, p, ip, field, value));
  }
  const steps: RawStep[] = [...before];
  if (Object.keys(patchSet).length || patchUnset.length) {
    const patch: MetaPatch = {};
    if (Object.keys(patchSet).length) patch.set = patchSet;
    if (patchUnset.length) patch.unset = patchUnset;
    const plan: { edits: Edit[]; meta?: MetaPatch } = { edits: [] };
    withMeta(n.text, ictx, plan, patch);
    steps.push({ note: ip, text: n.text, edits: plan.edits, meta: plan.meta, cur });
  }
  steps.push(...after);
  return { steps, result: res };
};

function linkLabel(is: PmIssue): string {
  if (is.key !== '') return baseOf(is.path).replace(/\.md$/, '');
  return is.title;
}

/** Unchecks a carried card body ("" = unchanged). */
function stripStatusForLane(body: string): string {
  const it = itemMatch(body);
  if (!it || it.box < 0) return '';
  if (statusDone(DEFAULT_STATUS_SET.of(body.slice(it.box, it.box + it.boxLen)))) return body.slice(0, it.box) + ' ' + body.slice(it.box + it.boxLen);
  return '';
}

// ---- issue.move -------------------------------------------------------------------------

// issue.move (SPEC-PROJECTS §3.1, registry 1.6.0; port of go/ops
// issuemove.go): a card move on a project board that also sets the issue
// note's `status` to the destination lane's title, in one plan (one
// changeset, one undo). Within a board it is card.move; across boards
// (backlog ↔ sprint) it is sprint.plan's insert-before-delete with
// relinked card links. A card that links no issue moves like a plain card.
const planIssueMove: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['issue', 'card', 'from', 'board', 'to_lane', 'to_index']);
  const issue = trimSpace(argStr(a, 'issue'));
  const cardArg = a.card == null ? null : decodeCardAddr(a.card);
  const from = trimSpace(argStr(a, 'from'));
  const boardArg = trimSpace(argStr(a, 'board'));
  const toLane = a.to_lane == null ? null : decodeLaneRef(a.to_lane, 'to_lane');
  const toIndex = argIntPtr(a, 'to_index');
  if ((issue === '') === (cardArg === null)) throw errf(ErrInvalidArgs, 'pass issue or card (with from)');
  if (cardArg && from === '') throw errf(ErrInvalidArgs, 'card needs from (the board holding it)');
  if (toIndex !== undefined && toIndex < 0) throw errf(ErrInvalidArgs, 'to_index must be ≥ 0');

  // the source: the issue's card, or the addressed card
  let ip = '';
  let anchor = from;
  if (issue !== '') {
    ip = issue;
    if (!ip.endsWith('.md')) ip += '.md';
    noteOf(inp, ip);
    anchor = ip;
  }
  let p: PmProject | null = null;
  let m: PmModel | null = null;
  const root = projectRoot(inp, anchor);
  if (root !== '') {
    p = loadProject(inp, root, ctx);
    if (ip !== '' && !p.issues.includes(ip)) p.issues.push(ip);
    m = buildModel(inp, p, ctx);
  } else if (ip !== '') throw errf(ErrInvalidArgs, `${ip} is not inside a project`);
  let is: PmIssue | null = null;
  let src = '';
  let sb: Board | null = null;
  let sc: Card | null = null;
  if (ip !== '') {
    is = m!.byPath.get(ip)!;
    if (is.card) {
      src = is.card.board;
      sb = is.card.b;
      sc = is.card.card;
    }
  } else {
    const { b, c: bctx } = boardOf(inp, from, ctx);
    const c = resolveCard(b, bctx, cardArg!);
    src = from;
    sb = b;
    sc = c;
    if (m) is = issueOfCard(m, from, b, c);
  }

  // the destination board and lane
  let dest = src;
  if (boardArg !== '') {
    dest = boardArg;
    if (!has(inp.notes, dest)) {
      if (has(inp.notes, dest + '.md')) dest += '.md';
      else if (p) dest = findBoard(p, inp, ctx, boardArg);
    }
    if (dest === '') throw errf(ErrNotFound, `board ${JSON.stringify(boardArg)} not found`);
  }
  if (dest === '') {
    dest = p!.backlog;
    if (dest === '') throw errf(ErrNotFound, `${ip} has no card and ${p!.file} has no backlog.md; pass board`);
  }
  const { b: db, n: dn, c: dctx } = boardOf(inp, dest, ctx);
  if (!db.lanes.length) throw errf(ErrInvalidArgs, `${dest} has no lanes`);
  let lane: Lane;
  if (toLane) lane = resolveLane(db, dctx, toLane);
  else if (sc && dest === src) lane = db.lanes[sc.lane];
  else lane = db.lanes[0];

  const res: Meta = { board: dest };
  const before: RawStep[] = [];
  const after: RawStep[] = [];
  if (sc && sb && dest === src) {
    // within the board: card.move
    const mv: Meta = { card: addrOf(sb, sc), to_lane: { title: lane.title, i: lane.index } };
    if (toIndex !== undefined) mv.to_index = toIndex;
    const plan = planCardMove(dn.text, mv, dctx);
    if (plan.edits.length) before.push({ note: dest, text: dn.text, edits: plan.edits });
    const r = plan.result as Meta | undefined;
    if (r && typeof r === 'object') res.card = r.card;
  } else {
    // across boards (sprint.plan's insert before delete), or a new card
    // for an issue that has none
    const at = laneIndexAfter(lane, toIndex ?? 1 << 30, null);
    let body: string;
    if (sc && sb) {
      body = cardBodyAcross(sb, sc, lane.complete, noteCtx(ctx, src, inp.notes[src]), ctx);
      body = relinkBody(new LinkIndex(linkFiles(inp)), body, src, dest);
      res.from = src;
    } else {
      body = cardLines(promoteLink(inp, ctx, dest, ip, linkLabel(is!)) + ' ^' + ctx.nextBlockID(), lane.complete, db.marker, db.indent, db.eol);
    }
    const ins = insertCardAt(db, lane, at, body);
    before.push({ note: dest, text: dn.text, edits: [ins] });
    if (sc && sb) after.push({ note: src, text: inp.notes[src].text, edits: deleteCards(sb, [sc]) });
    const na = parseKanban(apply(dn.text, [ins]));
    const l = na.lanes[lane.index];
    if (l && at < l.cards.length) res.card = addrOf(na, l.cards[at]);
  }

  const steps: RawStep[] = [...before];
  if (is) {
    res.issue = is.path;
    res.status = lane.title;
    const n = inp.notes[is.path];
    const ictx = noteCtx(ctx, is.path, n);
    const cur = noteMeta(n, ictx);
    if (!sameMetaValue(cur.status, lane.title)) {
      const plan: { edits: Edit[]; meta?: MetaPatch } = { edits: [] };
      withMeta(n.text, ictx, plan, { set: { status: lane.title } });
      steps.push({ note: is.path, text: n.text, edits: plan.edits, meta: plan.meta, cur });
    }
  }
  steps.push(...after);
  return { steps, result: res };
};

/** A card's body moving to a lane of another board: the checkbox follows
 *  a change of Complete-ness (card.move's rule) and the first line gains
 *  a ^id when it has none. */
function cardBodyAcross(b: Board, c: Card, toComplete: boolean, bctx: PlanCtx, ctx: PlanCtx): string {
  let body = cardBody(b, c);
  if (b.lanes[c.lane].complete !== toComplete) {
    const es = checkEdits(b, c, toComplete, bctx);
    if (es.length) {
      const n = normalize(b.text, es);
      body = apply(b.text, n).slice(c.start, c.textEnd + deltaOf(n));
    }
  }
  if (cardID(b, c) === '') body = appendIDFirstLine(body, ctx.nextBlockID());
  return body;
}

/** A frontmatter value equals a new one (JSON shapes). */
function sameMetaValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

// ---- issue.list -------------------------------------------------------------------------

const planIssueList: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['project', 'open', 'sprint', 'assignee', 'epic', 'milestone', 'label']);
  const open = argBoolPtr(a, 'open');
  const sprintArg = argStr(a, 'sprint');
  const assignee = argStr(a, 'assignee');
  const epicArg = argStr(a, 'epic');
  const msArg = argStr(a, 'milestone');
  const label = argStr(a, 'label');
  const p = loadProject(inp, argStr(a, 'project'), ctx);
  const m = buildModel(inp, p, ctx);
  let sprint = '';
  if (sprintArg !== '') {
    sprint = findSprint(p, inp, ctx, sprintArg);
    if (sprint === '') throw errf(ErrNotFound, `sprint ${JSON.stringify(sprintArg)} not found in ${p.file}`);
  }
  let epic = '';
  let ms = '';
  if (epicArg !== '') {
    epic = resolveRef(p, inp, ctx, p.file, epicArg, p.epics);
    if (epic === '') throw errf(ErrNotFound, `epic ${JSON.stringify(epicArg)} not found in ${p.file}`);
  }
  if (msArg !== '') {
    ms = resolveRef(p, inp, ctx, p.file, msArg, p.milestones);
    if (ms === '') throw errf(ErrNotFound, `milestone ${JSON.stringify(msArg)} not found in ${p.file}`);
  }
  let who = trimSpace(assignee);
  if (who.startsWith('@')) who = who.slice(1);
  const lab = label.startsWith('#') ? label.slice(1) : label;
  const list = [...m.issues].sort((x, y) => {
    const nx = issueNumber(x.path);
    const ny = issueNumber(y.path);
    if (nx !== ny) return nx - ny;
    return goCompare(x.path, y.path);
  });
  const out: Meta[] = [];
  for (const is of list) {
    if (open !== undefined && open === is.done) continue;
    if (sprint !== '' && (!is.card || is.card.board !== sprint)) continue;
    if (who !== '' && !eqFold(metaString(is.meta, 'assignee'), who)) continue;
    if (epic !== '' && is.epic !== epic) continue;
    if (ms !== '' && is.milestone !== ms) continue;
    if (label !== '' && !stringList(is.meta.labels).some((x) => eqFold(x, lab))) continue;
    out.push(issueView(is));
  }
  return { steps: [], result: { project: p.file, issues: out } };
};

/** The project planners (registry 1.6.0), by name. */
export const projectPlanners: Record<string, MultiPlanner> = {
  'project.status': planProjectStatus,
  'milestone.create': planMilestoneCreate,
  'epic.create': planEpicCreate,
  'issue.create': planIssueCreate,
  'issue.set': planIssueSet,
  'issue.move': planIssueMove,
  'issue.list': planIssueList,
  'roadmap.read': planRoadmapRead,
};
