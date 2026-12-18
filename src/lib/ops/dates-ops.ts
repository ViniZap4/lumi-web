// Date ops (docs/SPEC-DATES.md §3): date.set, agenda.read, daily.open.
// Port of lumi-spec go/ops datesops.go; the reader is dates.ts and the
// canvas timeline layout lives in canvas.ts.

import { statusCloses, statusDone, statusIsTask, statusView, type StatusView } from '@lumi/lfm/status';
import { cardDone } from './status-ops.ts';
import {
  DAY_MS,
  ErrInvalidArgs,
  ErrWrongKind,
  argBool,
  argBoolPtr,
  argIntPtr,
  argStr,
  argStrList,
  argsObj,
  errf,
  goCompare,
  goSort,
  isRecord,
  parseISODate,
  trimLeft,
  trimSpace,
  type PlanCtx,
} from './core.ts';
import { apply, diffRange, normalize, type Edit } from './edits.ts';
import { parseKanban, type Board, type Card } from './kanban.ts';
import { addrOf, needBoard, resolveCard, type CardAddr } from './board.ts';
import { LinkIndex, linkFiles, scanLinks, unescapeMD, type LinkRef } from './links.ts';
import { isTask, lineAddrOf, needMarkdown, resolveLine, scanMarkdown } from './markdown-ops.ts';
import { commitCanvas, dataCopy, isStr, jclone, jget, jset, jstr, needCanvas, nodeOf, parseCanvasText, staleCanvas, strOr, type JObj } from './canvas.ts';
import { currentMeta, withMeta, type MetaPatch } from './meta.ts';
import { cleanPath, exists, noteCtx, noteMeta, noteOf, type MultiPlanner } from './multi.ts';
import { appendPoint, parseTokens, tokenRemoval } from './tokens.ts';
import { lineAt } from './core.ts';
import {
  compactDates,
  dailyDate,
  dailyPath,
  datesOf,
  datesZero,
  emptyDates,
  frontmatterDates,
  mergeDates,
  nodeDates,
  normTime,
  parseDateTokens,
  parseISODateTime,
  parseRecurrence,
  primaryDate,
  renderDailyTemplate,
  validDate,
  type DateToken,
  type Dates,
} from './dates.ts';
import type { NoteIn, Plan, RawStep } from './plan.ts';
import { buildCreate, dirOfPath, resolveTemplateFor, templateParts, templateVars, tplCreate } from './templates.ts';

// ---- date.set ----------------------------------------------------------------------

const dateFields = new Set(['due', 'scheduled', 'start', 'end', 'date', 'time', 'remind', 'recurrence']);

interface Seg {
  s: string;
  off: number;
}

const reRemindValue = /^(\d{4}-\d{2}-\d{2})(?: (\d{1,2}:\d{2}))?$/;

function validDateValue(field: string, v: string, note: boolean): string {
  switch (field) {
    case 'due':
    case 'scheduled':
    case 'start':
    case 'end':
    case 'date':
      if (note) {
        const [d, t] = parseISODateTime(v);
        if (d) return t ? d + 'T' + t : d;
        throw errf(ErrInvalidArgs, `${field} must be YYYY-MM-DD or YYYY-MM-DDTHH:MM`);
      }
      if (!validDate(v)) throw errf(ErrInvalidArgs, `${field} must be YYYY-MM-DD`);
      return v;
    case 'time': {
      const hm = normTime(v);
      if (hm == null) throw errf(ErrInvalidArgs, 'time must be HH:MM');
      return hm;
    }
    case 'remind': {
      const m = reRemindValue.exec(v.replace('T', ' '));
      if (!m || !validDate(m[1])) throw errf(ErrInvalidArgs, 'remind must be YYYY-MM-DD or YYYY-MM-DD HH:MM');
      if (!m[2]) return m[1];
      const hm = normTime(m[2]);
      if (hm == null) throw errf(ErrInvalidArgs, 'remind time must be HH:MM');
      return note ? m[1] + 'T' + hm : m[1] + ' ' + hm;
    }
    case 'recurrence': {
      v = v.split(/\s+/).filter(Boolean).join(' ');
      if (!parseRecurrence(v)) throw errf(ErrInvalidArgs, 'recurrence must be a rule like "every week"');
      return v;
    }
  }
  throw errf(ErrInvalidArgs, `unknown field "${field}"`);
}

function canonicalDateToken(field: string, v: string, form: string): string {
  switch (field) {
    case 'due':
      return form === 'card' ? '@{' + v + '}' : '📅 ' + v;
    case 'scheduled':
      return '⏳ ' + v;
    case 'start':
      return '🛫 ' + v;
    case 'time':
      return '@@{' + v + '}';
    case 'remind':
      return '(@' + v + ')';
    case 'recurrence':
      return '🔁 ' + v;
  }
  return '';
}

type SegTok = DateToken & { seg: number };

/** Sets field on a task line, a card or a canvas node text (segs: the
 *  content lines, absolute offsets; appends go to segs[0]). */
function planDateOnSegs(segs: Seg[], field: string, val: string | null, form: string): Edit[] {
  const toks: SegTok[] = [];
  segs.forEach((s, i) => {
    for (const t of parseDateTokens(s.s)) toks.push({ ...t, seg: i });
  });
  const find = (f: string, pred?: (t: SegTok) => boolean) => toks.find((t) => t.field === f && (!pred || pred(t))) ?? null;
  const abs = (t: SegTok, s: number, e: number, ins: string): Edit => ({ from: segs[t.seg].off + s, to: segs[t.seg].off + e, insert: ins });
  const remove = (t: SegTok): Edit => {
    const [s, e] = tokenRemoval(segs[t.seg].s, t);
    return abs(t, s, e, '');
  };
  const appendTok = (tok: string): Edit => {
    const p = appendPoint(segs[0].s);
    return { from: segs[0].off + p, to: segs[0].off + p, insert: p > 0 ? ' ' + tok : tok };
  };
  const es: Edit[] = [];
  const simple = (t: SegTok | null, tok: () => string) => {
    if (t == null && val == null) return;
    if (t == null) es.push(appendTok(tok()));
    else if (val == null) es.push(remove(t));
    else es.push(abs(t, t.vStart, t.vEnd, val));
  };
  switch (field) {
    case 'due':
    case 'scheduled':
    case 'start':
    case 'recurrence':
      simple(find(field), () => canonicalDateToken(field, val!, form));
      break;
    case 'remind': {
      const t = find('remind');
      if (t == null && val == null) break;
      if (t == null) es.push(appendTok(canonicalDateToken('remind', val!, form)));
      else if (val == null) es.push(remove(t));
      else {
        const end = t.tEnd >= 0 ? t.tEnd : t.vEnd;
        let v = val;
        if (t.form !== 'reminder' && t.tStart >= 0 && t.tStart > t.vEnd && segs[t.seg].s[t.vEnd] === 'T') v = v.replace(' ', 'T');
        es.push(abs(t, t.vStart, end, v));
      }
      break;
    }
    case 'time': {
      const tt = find('time');
      if (tt != null || form === 'card') {
        simple(tt, () => canonicalDateToken('time', val!, form));
        break;
      }
      // Tasks have no time: it lives on a timed due (Dataview) or in the reminder.
      const due = find('due', (t) => t.tStart >= 0);
      if (due) {
        es.push(val == null ? abs(due, due.vEnd, due.tEnd, '') : abs(due, due.tStart, due.tEnd, val));
        break;
      }
      const rem = find('remind');
      if (rem) {
        if (val == null && rem.tStart >= 0) es.push(abs(rem, rem.vEnd, rem.tEnd, ''));
        else if (val == null) {
          // nothing to clear
        } else if (rem.tStart >= 0) es.push(abs(rem, rem.tStart, rem.tEnd, val));
        else es.push(abs(rem, rem.vEnd, rem.vEnd, ' ' + val));
        break;
      }
      if (val == null) break;
      const d = find('due');
      if (!d) throw errf(ErrInvalidArgs, 'a time needs a due date (set due first, or set remind)');
      es.push(appendTok(canonicalDateToken('remind', d.value + ' ' + val, form)));
      break;
    }
    default:
      throw errf(ErrInvalidArgs, `field "${field}" does not apply here`);
  }
  const out: Edit[] = [];
  for (const e of es) {
    if (e.from === e.to) {
      out.push(e);
      continue;
    }
    let cur = '';
    for (const s of segs) if (e.from >= s.off && e.to <= s.off + s.s.length) cur = s.s.slice(e.from - s.off, e.to - s.off);
    const t = diffRange(cur, e.insert, e.from);
    if (t) out.push(t);
  }
  return out;
}

/** The card's first line after the checkbox, then its continuation lines. */
export function cardSegs(b: Board, c: Card): Seg[] {
  const segs: Seg[] = [];
  let pos = c.textStart;
  while (pos <= c.textEnd) {
    const l = lineAt(b.text, pos);
    const ce = Math.min(l.cEnd, c.textEnd);
    segs.push({ s: b.text.slice(pos, ce), off: pos });
    if (l.next <= pos || l.next > c.textEnd) break;
    pos = l.next;
  }
  return segs;
}

export function cardDates(b: Board, c: Card): Dates {
  const d = emptyDates();
  for (const s of cardSegs(b, c)) mergeDates(d, datesOf(s.s));
  return d;
}

export function planDateSet(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['target', 'field', 'value']);
  const field = argStr(a, 'field');
  if (!('value' in a) || a.value === undefined) throw errf(ErrInvalidArgs, 'value is required (null clears)');
  const tgRaw = a.target;
  if (tgRaw != null && !isRecord(tgRaw)) throw errf(ErrInvalidArgs, 'args: target must be an object');
  const tg = argsObj(tgRaw ?? {}, ['id', 'lane', 'h', 'i', 'n', 'node', 'note', 'at']);
  const tID = argStr(tg, 'id');
  const tLane = argStr(tg, 'lane');
  const tH = argStr(tg, 'h');
  const tI = argIntPtr(tg, 'i');
  const tN = argIntPtr(tg, 'n');
  const tNode = argStr(tg, 'node');
  const isNote = argBool(tg, 'note');
  const tAt = argIntPtr(tg, 'at');
  let val: string | null = null;
  if (a.value !== null) {
    if (typeof a.value !== 'string') throw errf(ErrInvalidArgs, 'value must be a string or null');
    val = validDateValue(field, trimSpace(a.value), isNote);
  } else if (!dateFields.has(field)) throw errf(ErrInvalidArgs, `unknown field "${field}"`);

  if (isNote) {
    if (tID || tH || tNode) throw errf(ErrInvalidArgs, 'target: note takes no address');
    if (ctx.kind === 'canvas') throw errf(ErrWrongKind, 'canvas notes have no frontmatter');
    if (field === 'time') throw errf(ErrInvalidArgs, 'notes take a datetime due (YYYY-MM-DDTHH:MM), not time');
    const p: MetaPatch = {};
    const cur = currentMeta(text, ctx) ?? {};
    if (val == null) {
      if (Object.prototype.hasOwnProperty.call(cur, field)) p.unset = [field];
    } else p.set = { [field]: val };
    const plan: Plan = { edits: [] };
    withMeta(text, ctx, plan, p);
    const meta: Record<string, unknown> = { ...cur, ...(p.set ?? {}) };
    for (const k of p.unset ?? []) delete meta[k];
    plan.result = { target: { note: true }, dates: compactDates(frontmatterDates(meta)) };
    return plan;
  }
  if (field === 'end' || field === 'date') throw errf(ErrInvalidArgs, `${field} applies to notes only ({"note": true})`);
  if (tNode) {
    if (ctx.kind !== 'canvas') throw errf(ErrWrongKind, 'node targets apply to canvases');
    const p = needCanvas(text, ctx);
    const n = nodeOf(p, tNode);
    if (!n) throw staleCanvas(p, `node "${tNode}" not found`);
    const tv = jget(n.raw, 'text');
    if (n.typ !== 'text' || !isStr(tv)) throw errf(ErrInvalidArgs, 'dates live in text nodes');
    const nt = tv.s;
    const segs: Seg[] = [];
    let off = 0;
    for (const l of nt.split('\n')) {
      segs.push({ s: l.endsWith('\r') ? l.slice(0, -1) : l, off });
      off += l.length + 1;
    }
    const es = planDateOnSegs(segs, field, val, 'node');
    const newText = apply(nt, normalize(nt, es));
    const plan: Plan = { edits: [], result: { target: { node: tNode }, dates: compactDates(nodeDates(newText)) } };
    if (newText === nt) return plan;
    const out = jclone(n.raw) as JObj;
    jset(out, 'text', jstr(newText));
    const d = dataCopy(p);
    d.nodes = d.nodes.map((r) => (r === n.raw ? out : r));
    plan.edits = commitCanvas(text, p, d);
    return plan;
  }
  if (ctx.kind === 'canvas') throw errf(ErrInvalidArgs, 'canvas targets are {"node": id}');
  if (ctx.kind === 'board') {
    if (tN !== undefined) throw errf(ErrInvalidArgs, 'card targets are {id} or {lane, h, i}');
    const b = needBoard(text, ctx);
    const ca: CardAddr = { i: tI ?? 0 };
    if (tID) ca.id = tID;
    if (tLane) ca.lane = tLane;
    if (tH) ca.h = tH;
    if (tAt !== undefined) ca.at = tAt;
    const c = resolveCard(b, ctx, ca);
    const es = planDateOnSegs(cardSegs(b, c), field, val, 'card');
    const ab = parseKanban(apply(b.text, normalize(b.text, es)));
    const nc = ab.lanes[c.lane].cards[c.index];
    return { edits: es, result: { target: addrOf(ab, nc), dates: compactDates(cardDates(ab, nc)) } };
  }
  if (tLane || tI !== undefined) throw errf(ErrInvalidArgs, 'task targets are {id} or {h, n}');
  needMarkdown(ctx);
  const ls = scanMarkdown(text);
  const la: { id?: string; h?: string; n: number } = { n: tN ?? 0 };
  if (tID) la.id = tID;
  if (tH) la.h = tH;
  const i = resolveLine(text, ls, la, isTask, ctx);
  const l = ls[i];
  const es = planDateOnSegs([{ s: text.slice(l.contentStart, l.cEnd), off: l.contentStart }], field, val, 'task');
  const als = scanMarkdown(apply(text, normalize(text, es)));
  return { edits: es, result: { target: lineAddrOf(als, i, isTask), dates: compactDates(datesOf(als[i].s)) } };
}

// ---- agenda ------------------------------------------------------------------------------

/** One dated (or undated) thing in a book (SPEC-DATES §3.2), as the wire carries it. */
export interface AgendaItem {
  kind: 'task' | 'card' | 'canvas' | 'note' | 'daily';
  note: string;
  addr?: Record<string, unknown>;
  line?: number;
  order: number;
  title: string;
  date?: string;
  due?: string;
  scheduled?: string;
  start?: string;
  end?: string;
  time?: string;
  remind?: string;
  recurrence?: string;
  done: boolean;
  overdue?: boolean;
  lane?: string;
  board?: string;
  priority?: string;
  tags?: string[];
  assignees?: string[];
  color?: string;
  /** The task/card marker when it is not plain GFM (SPEC-PROJECTS §2). */
  status?: StatusView;
  /** The note this task or card links to when that note is an agenda
   *  item of its own with the same due or remind (a promoted item): the
   *  note's item is folded into this one (SPEC-DATES §3.2). */
  linked_note?: string;
  /** Server only. */
  note_id?: string;
  /** Server only: the id of linked_note. */
  linked_note_id?: string;
}

interface AgendaLink {
  wiki: boolean;
  target: string;
}

/** A note item's frontmatter status (not on the wire): closeAgendaByWorkflow
 *  closes it when it is its project's last workflow lane. */
const itemStatusMap = new WeakMap<AgendaItem, string>();

/** The unresolved links of the task/card items agendaNote built (not on the wire). */
const itemLinkMap = new WeakMap<AgendaItem, AgendaLink[]>();

function itemLinks(text: string): AgendaLink[] {
  const out: AgendaLink[] = [];
  for (const l of scanLinks(text, 0)) {
    if (l.embed) continue;
    out.push(l.wiki ? { wiki: true, target: l.target } : { wiki: false, target: l.dest });
  }
  return out;
}

function setLinks(it: AgendaItem, text: string): void {
  const ls = itemLinks(text);
  if (ls.length) itemLinkMap.set(it, ls);
}

function setDates(it: AgendaItem, d: Dates): void {
  const put = (k: 'due' | 'scheduled' | 'start' | 'end' | 'time' | 'remind' | 'recurrence' | 'priority', v: string) => {
    if (v) it[k] = v;
    else delete it[k];
  };
  put('due', d.due);
  put('scheduled', d.scheduled);
  put('start', d.start);
  put('end', d.end);
  put('time', d.time);
  put('remind', d.remind);
  put('recurrence', d.recurrence);
  put('priority', d.priority);
  const date = primaryDate(d);
  if (date) it.date = date;
  if (!it.time && d.remind.length === 16 && d.remind.slice(0, 10) === date) it.time = d.remind.slice(11);
}

/** Strips date and metadata tokens from a line of prose. */
export function agendaTitle(s: string): { title: string; tags: string[]; people: string[] } {
  const cut: Edit[] = [];
  const tags: string[] = [];
  const people: string[] = [];
  for (const t of parseDateTokens(s)) cut.push({ from: t.start, to: t.end, insert: '' });
  for (const t of parseTokens(s)) {
    if (t.field === 'tag') tags.push(t.value);
    else if (t.field === 'assignee') people.push(t.value);
    cut.push({ from: t.start, to: t.end, insert: '' });
  }
  // links read as their labels: [label](dest) → label, [[t|alias]] →
  // alias, [[t]] → t, [[#h]] → h (embeds stay as written)
  for (const l of scanLinks(s, 0)) {
    if (l.embed) continue;
    cut.push({ from: l.start, to: l.end, insert: linkLabelText(l) });
  }
  cut.sort((a, b) => a.from - b.from); // stable
  let out = '';
  let last = 0;
  for (const e of cut) {
    if (e.from < last) {
      if (e.to > last) last = e.to;
      continue;
    }
    out += s.slice(last, e.from);
    out += e.insert;
    last = e.to;
  }
  out += s.slice(last);
  return { title: trimSpace(out.replace(/[ \t]+/g, ' ')), tags, people };
}

/** What a link reads as in plain text. */
function linkLabelText(l: LinkRef): string {
  if (!l.wiki) return unescapeMD(l.label);
  if (l.hasAlias && trimSpace(l.alias) !== '') return trimSpace(l.alias);
  if (l.target !== '') return l.target;
  return l.frag;
}

export function agendaNoteTitle(p: string, meta: Record<string, unknown> | null): string {
  const t = meta?.title;
  if (typeof t === 'string' && trimSpace(t) !== '') return trimSpace(t);
  let base = p.slice(p.lastIndexOf('/') + 1);
  const i = base.lastIndexOf('.');
  if (i > 0) base = base.slice(0, i);
  return base;
}

function withLists(it: AgendaItem, tags: string[], people: string[]): AgendaItem {
  if (tags.length) it.tags = tags;
  if (people.length) it.assignees = people;
  return it;
}

/** Every agenda item of one note, unfiltered. */
export function agendaNote(p: string, n: NoteIn, ctx: PlanCtx): AgendaItem[] {
  const nc = noteCtx(ctx, p, n);
  const out: AgendaItem[] = [];
  let order = 0;
  const add = (it: AgendaItem) => {
    it.note = p;
    it.order = order++;
    out.push(it);
  };
  const text = n.text;
  const meta = nc.kind !== 'canvas' ? noteMeta(n, nc) : null;
  const day = dailyDate(p, nc.daily());
  if (day) add({ kind: 'daily', note: p, order: 0, title: agendaNoteTitle(p, null), date: day, addr: { note: true }, done: false });
  else {
    const fd = frontmatterDates(meta);
    if (!datesZero(fd)) {
      const it: AgendaItem = { kind: 'note', note: p, order: 0, title: agendaNoteTitle(p, meta), addr: { note: true }, done: false };
      setDates(it, fd);
      if (!it.date && fd.end) it.date = fd.end;
      const s = meta?.status;
      if (typeof s === 'string') {
        itemStatusMap.set(it, s);
        it.done = statusCloses(s, null);
      }
      add(it);
    }
  }
  if (nc.kind === 'board') {
    const b = parseKanban(text);
    const board = agendaNoteTitle(p, meta);
    for (const l of b.lanes) {
      for (const c of l.cards) {
        const segs = cardSegs(b, c);
        const d = cardDates(b, c);
        const { title, tags, people } = agendaTitle(segs[0].s);
        const it = withLists(
          {
            kind: 'card', note: p, order: 0, addr: addrOf(b, c) as unknown as Record<string, unknown>,
            line: countNL(text.slice(0, c.start)) + 1, title, lane: l.title, board,
            done: cardDone(nc, c) || l.complete || d.done !== '' || d.cancelled !== '',
          },
          tags, people,
        );
        if (!it.lane) delete it.lane;
        if (c.hasCheckbox) {
          // NON_TASK markers are not agenda items
          if (!statusIsTask(nc.statuses().of(c.status))) continue;
          const sv = statusView(nc.statuses(), c.status, c.modifier);
          if (sv) it.status = sv;
        }
        setDates(it, d);
        setLinks(it, text.slice(c.textStart, c.textEnd));
        add(it);
      }
    }
  } else if (nc.kind === 'canvas') {
    let cp;
    try {
      cp = parseCanvasText(text);
    } catch {
      return out;
    }
    for (const nd of cp.nodes) {
      const tv = jget(nd.raw, 'text');
      if (nd.typ !== 'text' || !isStr(tv)) continue;
      const d = nodeDates(tv.s);
      if (datesZero(d) && d.recurrence === '') continue;
      let first = '';
      for (const l of tv.s.split('\n')) {
        if (trimSpace(l) !== '') {
          first = l.endsWith('\r') ? l.slice(0, -1) : l;
          break;
        }
      }
      first = trimLeft(first, '# ');
      if (first.startsWith('- [ ] ')) first = first.slice(6);
      if (first.startsWith('- [x] ')) first = first.slice(6);
      const { title, tags, people } = agendaTitle(first);
      const it = withLists({ kind: 'canvas', note: p, order: 0, addr: { node: nd.id }, title, done: d.done !== '' || d.cancelled !== '' }, tags, people);
      const color = strOr(jget(nd.raw, 'color'), '');
      if (color) it.color = color;
      setDates(it, d);
      add(it);
    }
  } else {
    const ls = scanMarkdown(text);
    ls.forEach((l, i) => {
      if (!isTask(l)) return;
      const d = datesOf(l.s);
      const { title, tags, people } = agendaTitle(text.slice(l.contentStart, l.cEnd));
      const st = nc.statuses().of(l.status);
      // NON_TASK markers are not agenda items
      if (!statusIsTask(st)) return;
      const it = withLists(
        {
          kind: 'task', note: p, order: 0, addr: lineAddrOf(ls, i, isTask) as unknown as Record<string, unknown>, line: i + 1, title,
          done: statusDone(st) || d.done !== '' || d.cancelled !== '',
        },
        tags, people,
      );
      const sv = statusView(nc.statuses(), l.status, l.mod);
      if (sv) it.status = sv;
      setDates(it, d);
      setLinks(it, text.slice(l.contentStart, l.cEnd));
      add(it);
    });
  }
  return out;
}

function countNL(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 10) n++;
  return n;
}

/** agenda.read's args. */
export interface AgendaQuery {
  from: string;
  to: string;
  include?: string[];
  done?: boolean;
  overdue?: boolean;
  undated?: boolean;
  limit?: number;
}

const agendaKinds = new Set(['tasks', 'cards', 'canvas', 'notes', 'daily']);
const kindGroup: Record<string, string> = { task: 'tasks', card: 'cards', canvas: 'canvas', note: 'notes', daily: 'daily' };

export function parseAgendaQuery(raw: unknown): Required<Omit<AgendaQuery, 'overdue'>> & { overdue?: boolean } {
  const a = argsObj(raw, ['from', 'to', 'include', 'done', 'overdue', 'undated', 'limit']);
  const q = {
    from: argStr(a, 'from'),
    to: argStr(a, 'to'),
    include: argStrList(a, 'include'),
    done: argBool(a, 'done'),
    overdue: argBoolPtr(a, 'overdue'),
    undated: argBool(a, 'undated'),
    limit: argIntPtr(a, 'limit') ?? 0,
  };
  if (!validDate(q.from) || !validDate(q.to) || q.to < q.from) throw errf(ErrInvalidArgs, 'from and to are YYYY-MM-DD with from ≤ to');
  if (parseISODate(q.to)! - parseISODate(q.from)! > 366 * DAY_MS) throw errf(ErrInvalidArgs, 'the window is at most 366 days');
  for (const k of q.include) if (!agendaKinds.has(k)) throw errf(ErrInvalidArgs, `include: unknown kind "${k}"`);
  if (q.limit <= 0 || q.limit > 2000) q.limit = 2000;
  return q;
}

export interface AgendaResult {
  from: string;
  to: string;
  today: string;
  items: AgendaItem[];
  truncated?: boolean;
}

/** Sets linked_note on every task and card (built by agendaNote) whose
 *  text links, through the shared resolver relative to its note, to a
 *  "note" item with the same due or the same remind (SPEC-DATES §3.2).
 *  paths are the book's files. filterAgenda then drops those notes' items. */
export function linkAgenda(items: AgendaItem[], paths: readonly string[]): void {
  const notes = new Map<string, AgendaItem>();
  for (const it of items) if (it.kind === 'note') notes.set(it.note, it);
  if (!notes.size) return;
  let ix: LinkIndex | null = null;
  for (const it of items) {
    delete it.linked_note;
    const ls = itemLinkMap.get(it);
    if ((it.kind !== 'task' && it.kind !== 'card') || !ls) continue;
    ix ??= new LinkIndex(paths);
    for (const l of ls) {
      const p = l.wiki ? (ix.resolve(it.note, l.target)?.path ?? null) : ix.resolveMarkdown(it.note, l.target);
      if (!p || p === it.note) continue;
      const n = notes.get(p);
      if (!n) continue;
      if ((it.due && it.due === n.due) || (it.remind && it.remind === n.remind)) {
        it.linked_note = p;
        break;
      }
    }
  }
}

/** Selects and sorts items for a query (SPEC-DATES §3.2). A "note" item
 *  is dropped when a selected task or card stands for it (linked_note). */
export function filterAgenda(items: readonly AgendaItem[], q: AgendaQuery, today: string): AgendaResult {
  const inc = new Set(q.include ?? []);
  const overdue = q.overdue == null || q.overdue;
  const limit = q.limit && q.limit > 0 && q.limit <= 2000 ? q.limit : 2000;
  const inW = (d: string | undefined) => !!d && d.slice(0, 10) >= q.from && d.slice(0, 10) <= q.to;
  const out: AgendaItem[] = [];
  for (const src of items) {
    if (inc.size && !inc.has(kindGroup[src.kind])) continue;
    if (src.done && !q.done) continue;
    const it: AgendaItem = { ...src };
    if (!it.done && it.due && it.due < today) it.overdue = true;
    else delete it.overdue;
    let ok = false;
    let dated = false;
    for (const d of [it.due, it.scheduled, it.start, it.end, it.date, it.remind]) {
      if (d) {
        dated = true;
        ok = ok || inW(d);
      }
    }
    const s = it.start || it.date || '';
    const e = it.end || it.due || '';
    if (s && e && s <= q.to && e >= q.from) ok = true;
    if (!ok && overdue && !it.done && it.due && it.due < q.from) {
      ok = true;
      it.date = it.due;
    }
    if (!ok && !dated && q.undated && (it.kind === 'task' || it.kind === 'card')) ok = true;
    if (ok) out.push(it);
  }
  const linked = new Set<string>();
  for (const it of out) if (it.linked_note) linked.add(it.linked_note);
  if (linked.size) {
    for (let i = out.length - 1; i >= 0; i--) if (out[i].kind === 'note' && linked.has(out[i].note)) out.splice(i, 1);
  }
  out.sort((a, b) => {
    const ad = a.date ?? '';
    const bd = b.date ?? '';
    if ((ad === '') !== (bd === '')) return ad !== '' ? -1 : 1;
    if (ad !== bd) return ad < bd ? -1 : 1;
    const at = a.time ?? '';
    const bt = b.time ?? '';
    if (at !== bt) return at < bt ? -1 : 1;
    if (a.note !== b.note) return goCompare(a.note, b.note);
    return a.order - b.order;
  });
  const res: AgendaResult = { from: q.from, to: q.to, today, items: out };
  if (out.length > limit) {
    res.items = out.slice(0, limit);
    res.truncated = true;
  }
  return res;
}

function stringList(v: unknown): string[] {
  if (Array.isArray(v)) {
    const out: string[] = [];
    for (const e of v) if (typeof e === 'string' && trimSpace(e) !== '') out.push(trimSpace(e));
    return out;
  }
  if (typeof v === 'string' && trimSpace(v) !== '') return [trimSpace(v)];
  return [];
}

/** The folder and workflow lanes of a project note: p is <dir>/project.md
 *  (or project.md at the root) with `lumi: project` and a workflow. */
export function projectWorkflow(p: string, n: NoteIn, ctx: PlanCtx): { dir: string; workflow: string[] } | null {
  if (p !== 'project.md' && !p.endsWith('/project.md')) return null;
  const meta = noteMeta(n, noteCtx(ctx, p, n));
  if (meta?.lumi !== 'project') return null;
  const wf = stringList(meta.workflow);
  if (!wf.length) return null;
  return { dir: dirOfPath(p), workflow: wf };
}

/** Marks done every "note" item whose frontmatter status is the last lane
 *  of the workflow of the nearest project enclosing it (SPEC-DATES §3.2).
 *  Run it over every item of the book before filterAgenda. */
export function closeAgendaByWorkflow(items: AgendaItem[], workflows: ReadonlyMap<string, string[]>): void {
  if (!workflows.size) return;
  for (const it of items) {
    const st = itemStatusMap.get(it) ?? '';
    if (it.kind !== 'note' || it.done || st === '') continue;
    let best: string | null = null;
    for (const d of workflows.keys()) {
      if ((d === '' || it.note.startsWith(d + '/')) && (best == null || d.length > best.length)) best = d;
    }
    if (best != null && statusCloses(st, workflows.get(best)!)) it.done = true;
  }
}

export const planAgendaRead: MultiPlanner = (inp, raw, ctx) => {
  const q = parseAgendaQuery(raw);
  const all: AgendaItem[] = [];
  const wfs = new Map<string, string[]>();
  for (const k of goSort(Object.keys(inp.notes))) {
    all.push(...agendaNote(k, inp.notes[k], ctx));
    const w = projectWorkflow(k, inp.notes[k], ctx);
    if (w) wfs.set(w.dir, w.workflow);
  }
  closeAgendaByWorkflow(all, wfs);
  linkAgenda(all, linkFiles(inp));
  return { steps: [], result: filterAgenda(all, q, ctx.today()) };
};

// ---- daily.open ----------------------------------------------------------------------------

export const planDailyOpen: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['date', 'template']);
  let date = argStr(a, 'date');
  const tplArg = argStr(a, 'template');
  if (date === '') date = ctx.today();
  if (!validDate(date)) throw errf(ErrInvalidArgs, 'date must be YYYY-MM-DD');
  const cfg = ctx.daily();
  const p = cleanPath(dailyPath(date, cfg), '');
  if (exists(inp, p)) return { steps: [], result: { path: p, date, created: false } };
  const tpl = tplArg || cfg.template || '';
  const vars = templateVars(ctx, p.slice(p.lastIndexOf('/') + 1).replace(/\.md$/, ''), dirOfPath(p));
  vars.date = date;
  vars.date_format = cfg.format;
  const c = tplCreate({ path: p, kind: 'markdown', vars });
  if (tpl) {
    const r = resolveTemplateFor(inp, tpl, ctx);
    if (templateParts(r.path, r.note, ctx).kind === 'canvas') throw errf(ErrInvalidArgs, `a daily note cannot use the canvas template ${r.path}`);
    c.tplPath = r.path;
    c.tpl = r.note;
  }
  const { step, cursor } = buildCreate(c, ctx);
  const res: Record<string, unknown> = { path: p, date, created: true };
  if (cursor >= 0) res.cursor = cursor;
  return { steps: [step], result: res };
};

/** Convenience for views: the merged dates of an agenda item's raw text. */
export { datesOf, nodeDates };
