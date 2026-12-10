// Note-board flow (docs/SPEC-QUADRO-VIVO.md §2.2), port of go/ops
// boardflow.go: the lumi-only `lumi-flow` frontmatter key groups lanes into
// steps and declares transitions, the policy, follow rules and lane tones.
// The Obsidian file stays linear; lumi never reorders lanes for the flow.
//
//   lumi-flow:
//     steps: [ [Backlog], [A fazer], [Fazendo], [Revisão, Reprovado], [Concluído] ]
//     to: {Revisão: [Concluído, Reprovado], Reprovado: [Fazendo]}
//     policy: free
//     follow: {started: Fazendo, all_done: Concluído}
//
// The canonical writer puts one space inside the outer brackets of `steps`,
// so the text never contains `[[` or `]]` (never a wikilink).

import { ErrInvalidArgs, OpError, eolOf, errf, goCompare, goJSONString, isRecord, splitLinesK, trimSpace, utf8Len, type FollowRule, type IssueStatus, type PlanCtx } from './core.ts';
import { diffRange } from './edits.ts';
import { findFrontmatter, fmKeys } from './meta.ts';
import { FlowBlock, FlowConfirm, FlowFree, FLOW_MAX_PER_STEP, FLOW_MAX_STEP } from './flow.ts';
import type { Board } from './kanban.ts';
import { needBoard } from './board.ts';
import type { Plan } from './plan.ts';

export const BoardFlowKey = 'lumi-flow';
const boardFlowMax = 2048;
const reTone = /^(ink|muted)$|^(primary|secondary|accent|success|warning|danger|info)(-strong)?$|^[1-6]$/;

/** A note board's flow. */
export interface BoardFlow {
  steps: string[][];
  to?: Record<string, string[]>;
  policy?: string;
  follow?: Record<string, string | null>;
  tones?: Record<string, string>;
}

/** Reads `lumi-flow` from a whole board file against its lanes (titles in
 *  file order): flow null and warning '' when absent; flow null plus a
 *  warning when invalid (the board opens as plain columns). */
export function readBoardFlow(text: string, lanes: readonly string[] | null): { flow: BoardFlow | null; warning: string } {
  const b = findFrontmatter(text);
  if (!b.ok) return { flow: null, warning: '' };
  for (const k of fmKeys(text, b)) {
    if (k.key !== BoardFlowKey) continue;
    const v = parseFlowBlock(text.slice(k.start, k.end));
    if (v == null) return { flow: null, warning: 'lumi-flow is not valid YAML' };
    try {
      return { flow: normalizeBoardFlow(v, lanes), warning: '' };
    } catch (e) {
      return { flow: null, warning: e instanceof OpError ? e.message : String(e) };
    }
  }
  return { flow: null, warning: '' };
}

const yamlIndent = (l: string) => l.length - l.replace(/^[ \t]+/, '').length;

/** A `lumi-flow:` block: sub-keys one level deeper, each an inline flow
 *  value or (for maps) a nested block of `k: v` lines. null when invalid. */
function parseFlowBlock(block: string): Record<string, unknown> | null {
  const lines = block.replace(/[\r\n]+$/, '').replaceAll('\r\n', '\n').split('\n');
  const head = lines[0];
  const hi = head.indexOf(':');
  if (hi >= 0) {
    const rest = trimSpace(head.slice(hi + 1));
    if (rest !== '') {
      const v = parseFlowValue(rest);
      return v.ok && isRecord(v.v) ? v.v : null;
    }
  }
  const out: Record<string, unknown> = {};
  let cur = '';
  let sub: Record<string, unknown> | null = null;
  let base = -1;
  for (const l of lines.slice(1)) {
    const t = trimSpace(l);
    if (t === '' || t.startsWith('#')) continue;
    const ind = yamlIndent(l);
    if (base < 0) base = ind;
    const kv = splitFlowKey(t);
    if (!kv) return null;
    if (ind === base) {
      cur = kv.k;
      sub = null;
      if (kv.v === '') {
        sub = {};
        out[kv.k] = sub;
        continue;
      }
      const pv = parseFlowValue(kv.v);
      if (!pv.ok) return null;
      out[kv.k] = pv.v;
      continue;
    }
    if (!sub || cur === '') return null;
    const pv = parseFlowValue(kv.v);
    if (!pv.ok) return null;
    sub[kv.k] = pv.v;
  }
  return out;
}

function splitFlowKey(s: string): { k: string; v: string } | null {
  const p = new FlowParser(s);
  const k = p.scalar(':');
  if (k == null || p.i >= s.length || s[p.i] !== ':') return null;
  return { k, v: trimSpace(s.slice(p.i + 1)) };
}

function parseFlowValue(s: string): { ok: boolean; v: unknown } {
  const p = new FlowParser(trimSpace(s));
  const r = p.value('');
  p.ws();
  return { ok: r.ok && p.i === p.s.length, v: r.v };
}

class FlowParser {
  i = 0;
  constructor(readonly s: string) {}

  ws(): void {
    while (this.i < this.s.length && (this.s[this.i] === ' ' || this.s[this.i] === '\t')) this.i++;
  }

  value(stop: string): { ok: boolean; v: unknown } {
    const bad = { ok: false, v: null };
    this.ws();
    if (this.i >= this.s.length) return bad;
    const c = this.s[this.i];
    if (c === '[') {
      this.i++;
      const out: unknown[] = [];
      for (;;) {
        this.ws();
        if (this.s[this.i] === ']') {
          this.i++;
          return { ok: true, v: out };
        }
        const r = this.value(',]');
        if (!r.ok) return bad;
        out.push(r.v);
        this.ws();
        if (this.s[this.i] === ',') {
          this.i++;
          continue;
        }
        if (this.s[this.i] === ']') {
          this.i++;
          return { ok: true, v: out };
        }
        return bad;
      }
    }
    if (c === '{') {
      this.i++;
      const out: Record<string, unknown> = {};
      for (;;) {
        this.ws();
        if (this.s[this.i] === '}') {
          this.i++;
          return { ok: true, v: out };
        }
        const k = this.scalar(':,}');
        if (k == null || this.i >= this.s.length || this.s[this.i] !== ':') return bad;
        this.i++;
        const r = this.value(',}');
        if (!r.ok) return bad;
        out[k] = r.v;
        this.ws();
        if (this.s[this.i] === ',') {
          this.i++;
          continue;
        }
        if (this.s[this.i] === '}') {
          this.i++;
          return { ok: true, v: out };
        }
        return bad;
      }
    }
    const quoted = c === '"' || c === "'";
    const s = this.scalar(stop);
    if (s == null) return bad;
    if (!quoted && (s === 'null' || s === '~' || s === '')) return { ok: true, v: null };
    return { ok: true, v: s };
  }

  /** A quoted or plain scalar up to one of stop's characters (null = bad). */
  scalar(stop: string): string | null {
    this.ws();
    const s = this.s;
    if (this.i >= s.length) return '';
    const q = s[this.i];
    if (q === '"') {
      let j = this.i + 1;
      while (j < s.length && s[j] !== '"') {
        if (s[j] === '\\') j++;
        j++;
      }
      if (j >= s.length) return null;
      let v: unknown;
      try {
        v = JSON.parse(s.slice(this.i, j + 1));
      } catch {
        return null;
      }
      this.i = j + 1;
      return typeof v === 'string' ? v : null;
    }
    if (q === "'") {
      let b = '';
      let j = this.i + 1;
      for (;;) {
        if (j >= s.length) return null;
        if (s[j] === "'") {
          if (j + 1 < s.length && s[j + 1] === "'") {
            b += "'";
            j += 2;
            continue;
          }
          break;
        }
        b += s[j];
        j++;
      }
      this.i = j + 1;
      return b;
    }
    let j = this.i;
    while (j < s.length && !stop.includes(s[j]) && !'[]{}'.includes(s[j])) {
      if (s[j] === ':' && stop.includes(':')) break;
      j++;
    }
    const v = trimSpace(s.slice(this.i, j));
    this.i = j;
    return v;
  }
}

/** Validates a flow value against the board's lanes (null = any lane):
 *  throws invalid_args. */
export function normalizeBoardFlow(v: unknown, lanes: readonly string[] | null): BoardFlow {
  const bad = (m: string) => errf(ErrInvalidArgs, 'lumi-flow: ' + m);
  if (!isRecord(v)) throw bad('an object with steps');
  const lane = new Set(lanes ?? []);
  const known = (s: string) => lanes == null || lane.has(s);
  for (const k of Object.keys(v)) if (!['steps', 'to', 'policy', 'follow', 'tones'].includes(k)) throw bad(`unknown key "${k}"`);
  const steps = v.steps;
  if (!Array.isArray(steps) || !steps.length) throw bad('steps is a list of lane lists');
  if (steps.length > FLOW_MAX_STEP + 1) throw bad(`at most ${FLOW_MAX_STEP + 1} steps`);
  const f: BoardFlow = { steps: [] };
  const seen = new Set<string>();
  for (const st of steps) {
    if (!Array.isArray(st) || !st.length || st.length > FLOW_MAX_PER_STEP) throw bad(`each step lists 1 to ${FLOW_MAX_PER_STEP} lanes`);
    const row: string[] = [];
    for (const x of st) {
      if (typeof x !== 'string' || trimSpace(x) === '') throw bad('a lane title is a non-empty string');
      if (!known(x)) throw bad(`no lane "${x}"`);
      if (seen.has(x)) throw bad(`lane "${x}" is in two steps`);
      seen.add(x);
      row.push(x);
    }
    f.steps.push(row);
  }
  if (v.to != null) {
    if (!isRecord(v.to)) throw bad('to maps a lane to a list of lanes');
    f.to = {};
    for (const [from, x] of Object.entries(v.to)) {
      if (!known(from)) throw bad(`no lane "${from}"`);
      if (!Array.isArray(x)) throw bad('to maps a lane to a list of lanes');
      const dup = new Set<string>();
      const targets: string[] = [];
      for (const y of x) {
        if (typeof y !== 'string' || !known(y)) throw bad(`to: no lane ${String(y)}`);
        if (y === from || dup.has(y)) throw bad(`to: "${y}" repeats or names itself`);
        dup.add(y);
        targets.push(y);
      }
      f.to[from] = targets;
    }
  }
  if (v.policy != null) {
    const s = typeof v.policy === 'string' ? v.policy : '';
    if (s !== FlowFree && s !== FlowConfirm && s !== FlowBlock) throw bad('policy is free, confirm or block');
    f.policy = s;
  }
  if (v.follow != null) {
    if (!isRecord(v.follow)) throw bad('follow maps started / all_done / reopened to lanes');
    f.follow = {};
    for (const [k, x] of Object.entries(v.follow)) {
      if (!['started', 'all_done', 'reopened'].includes(k)) throw bad(`follow: unknown trigger "${k}"`);
      if (x == null) {
        f.follow[k] = null;
        continue;
      }
      if (typeof x !== 'string' || !known(x)) throw bad(`follow: no lane ${String(x)}`);
      f.follow[k] = x;
    }
  }
  if (v.tones != null) {
    if (!isRecord(v.tones)) throw bad('tones maps a lane to a tone');
    f.tones = {};
    for (const [k, x] of Object.entries(v.tones)) {
      const s = typeof x === 'string' ? x : '';
      if (!known(k) || !reTone.test(s)) throw bad(`tones: "${k}" → ${String(x)}`);
      f.tones[k] = s;
    }
  }
  if (utf8Len(boardFlowYAML(f, '\n')) > boardFlowMax) throw bad('exceeds 2 KiB');
  return f;
}

/** The board's columns: the listed steps (lanes still on the board),
 *  then every lane missing from steps as its own step, file order. */
export function boardFlowColumns(f: BoardFlow, lanes: readonly string[]): string[][] {
  const have = new Set(lanes);
  const listed = new Set<string>();
  const out: string[][] = [];
  for (const st of f.steps) {
    const row: string[] = [];
    for (const l of st) {
      listed.add(l);
      if (have.has(l)) row.push(l);
    }
    if (row.length) out.push(row);
  }
  for (const l of lanes) {
    if (!listed.has(l)) {
      out.push([l]);
      listed.add(l);
    }
  }
  return out;
}

/** The flow lowered into a registry the flow functions read: one entry
 *  per lane (id = title). complete names the done lanes. */
export function boardFlowStages(f: BoardFlow, lanes: readonly string[], complete: ReadonlySet<string> | Record<string, boolean>): IssueStatus[] {
  const isDone = (l: string) => (complete instanceof Set ? complete.has(l) : !!(complete as Record<string, boolean>)[l]);
  const out: IssueStatus[] = [];
  boardFlowColumns(f, lanes).forEach((col, i) => {
    for (const l of col) {
      const s: IssueStatus = { id: l, name: l, category: isDone(l) ? 'done' : 'active', step: i };
      if (f.to && Object.prototype.hasOwnProperty.call(f.to, l)) s.to = [...f.to[l]];
      out.push(s);
    }
  });
  return out;
}

/** The board's follow rule (null without follow). */
export function boardFlowRule(f: BoardFlow | null): FollowRule | null {
  if (!f || !f.follow) return null;
  return { started: f.follow.started ?? null, all_done: f.follow.all_done ?? null, reopened: f.follow.reopened ?? null };
}

function yamlFlowScalar(s: string): string {
  if (s === '' || trimSpace(s) !== s || /[:#,[\]{}"'&*!|>%@`]/.test(s) || s === 'null' || s === '~' || s === 'true' || s === 'false') return goJSONString(s);
  if (/^[+-]?(\d[\d_]*\.?[\d_]*|\.\d+)([eE][+-]?\d+)?$/.test(s) || /^[+-]?(inf|infinity|nan)$/i.test(s) || /^[+-]?0[xX][0-9a-fA-F.]+([pP][+-]?\d+)?$/.test(s)) return goJSONString(s);
  return s;
}

const flowList = (l: readonly string[]) => '[' + l.map(yamlFlowScalar).join(', ') + ']';

function flowMap(order: readonly string[], m: Record<string, string>): string {
  const parts: string[] = [];
  const done = new Set<string>();
  for (const k of order) {
    if (Object.prototype.hasOwnProperty.call(m, k) && !done.has(k)) {
      parts.push(yamlFlowScalar(k) + ': ' + m[k]);
      done.add(k);
    }
  }
  for (const k of Object.keys(m).filter((k) => !done.has(k)).sort(goCompare)) parts.push(yamlFlowScalar(k) + ': ' + m[k]);
  return '{' + parts.join(', ') + '}';
}

/** The canonical `lumi-flow:` block (each line ends with eol). */
export function boardFlowYAML(f: BoardFlow, eol: string): string {
  let out = BoardFlowKey + ':' + eol + '  steps: [ ' + f.steps.map(flowList).join(', ') + ' ]' + eol;
  const order = f.steps.flat();
  if (f.to && Object.keys(f.to).length) {
    const m: Record<string, string> = {};
    for (const [k, v] of Object.entries(f.to)) m[k] = flowList(v);
    out += '  to: ' + flowMap(order, m) + eol;
  }
  if (f.policy) out += '  policy: ' + f.policy + eol;
  if (f.follow && Object.keys(f.follow).length) {
    const m: Record<string, string> = {};
    for (const [k, v] of Object.entries(f.follow)) m[k] = v == null ? 'null' : yamlFlowScalar(v);
    out += '  follow: ' + flowMap(['started', 'all_done', 'reopened'], m) + eol;
  }
  if (f.tones && Object.keys(f.tones).length) out += '  tones: ' + flowMap(order, { ...f.tones }) + eol;
  return out;
}

/** The flow as a meta value (external mode; Go's JSON with omitempty). */
export function boardFlowValue(f: BoardFlow): Record<string, unknown> {
  const out: Record<string, unknown> = { steps: f.steps.map((s) => [...s]) };
  if (f.to && Object.keys(f.to).length) out.to = f.to;
  if (f.policy) out.policy = f.policy;
  if (f.follow && Object.keys(f.follow).length) out.follow = f.follow;
  if (f.tones && Object.keys(f.tones).length) out.tones = f.tones;
  return out;
}

export function boardLanes(b: Board): { lanes: string[]; complete: Set<string> } {
  const lanes: string[] = [];
  const complete = new Set<string>();
  for (const l of b.lanes) {
    lanes.push(l.title);
    if (l.complete) complete.add(l.title);
  }
  return { lanes, complete };
}

/** The board's valid flow (null when absent or invalid). */
export function boardFlowOf(text: string, b: Board, ctx: PlanCtx): BoardFlow | null {
  const { lanes } = boardLanes(b);
  if (ctx.inline()) return readBoardFlow(text, lanes).flow;
  const v = ctx.meta?.[BoardFlowKey];
  if (v === undefined) return null;
  try {
    return normalizeBoardFlow(v, lanes);
  } catch {
    return null;
  }
}

/** Writes (or, with f null, removes) lumi-flow: inline as a minimal edit
 *  of the frontmatter in the canonical form, external as a meta patch. */
export function planBoardFlowMeta(text: string, ctx: PlanCtx, plan: Plan, f: BoardFlow | null): void {
  if (!ctx.inline()) {
    const m = plan.meta ?? {};
    if (f == null) {
      if (ctx.meta && Object.prototype.hasOwnProperty.call(ctx.meta, BoardFlowKey)) m.unset = [...(m.unset ?? []), BoardFlowKey];
    } else m.set = { ...(m.set ?? {}), [BoardFlowKey]: boardFlowValue(f) };
    if (Object.keys(m.set ?? {}).length || (m.unset ?? []).length) plan.meta = m;
    else delete plan.meta;
    return;
  }
  const b = findFrontmatter(text);
  const eol = eolOf(text);
  if (!b.ok) {
    if (f) plan.edits.push({ from: 0, to: 0, insert: '---' + eol + boardFlowYAML(f, eol) + '---' + eol });
    return;
  }
  for (const k of fmKeys(text, b)) {
    if (k.key !== BoardFlowKey) continue;
    const e = diffRange(text.slice(k.start, k.end), f ? boardFlowYAML(f, eol) : '', k.start);
    if (e) plan.edits.push(e);
    return;
  }
  if (!f) return;
  let at = b.bodyStart;
  for (const l of splitLinesK(text.slice(0, b.closeStart))) if (l.start >= b.bodyStart && trimSpace(l.s) !== '') at = l.end;
  plan.edits.push({ from: at, to: at, insert: boardFlowYAML(f, eol) });
}

/** The flow after a lane rename (null when nothing changes). */
export function boardFlowRenamed(f: BoardFlow | null, from: string, to: string): BoardFlow | null {
  if (!f || from === to) return null;
  const sw = (s: string) => (s === from ? to : s);
  let hit = false;
  const n: BoardFlow = { steps: f.steps.map((st) => st.map((l) => ((hit ||= l === from), sw(l)))) };
  if (f.policy) n.policy = f.policy;
  if (f.to) {
    n.to = {};
    for (const [k, v] of Object.entries(f.to)) {
      hit ||= k === from;
      n.to[sw(k)] = v.map((l) => ((hit ||= l === from), sw(l)));
    }
  }
  if (f.follow) {
    n.follow = {};
    for (const [k, v] of Object.entries(f.follow)) {
      if (v != null) {
        hit ||= v === from;
        n.follow[k] = sw(v);
      } else n.follow[k] = null;
    }
  }
  if (f.tones) {
    n.tones = {};
    for (const [k, v] of Object.entries(f.tones)) {
      hit ||= k === from;
      n.tones[sw(k)] = v;
    }
  }
  return hit ? n : null;
}

/** The flow after a lane delete: null when nothing changes; removeAll
 *  when no step is left (the key goes). */
export function boardFlowWithout(f: BoardFlow | null, lane: string): { flow: BoardFlow | null; removeAll: boolean } {
  if (!f) return { flow: null, removeAll: false };
  let hit = false;
  const n: BoardFlow = { steps: [] };
  if (f.policy) n.policy = f.policy;
  for (const st of f.steps) {
    const row = st.filter((l) => (l === lane ? ((hit = true), false) : true));
    if (row.length) n.steps.push(row);
  }
  if (f.to) {
    n.to = {};
    for (const [k, v] of Object.entries(f.to)) {
      if (k === lane) {
        hit = true;
        continue;
      }
      n.to[k] = v.filter((l) => (l === lane ? ((hit = true), false) : true));
    }
  }
  if (f.follow) {
    n.follow = {};
    for (const [k, v] of Object.entries(f.follow)) {
      if (v != null && v === lane) {
        hit = true;
        n.follow[k] = null;
        continue;
      }
      n.follow[k] = v;
    }
  }
  if (f.tones) {
    n.tones = {};
    for (const [k, v] of Object.entries(f.tones)) {
      if (k === lane) {
        hit = true;
        continue;
      }
      n.tones[k] = v;
    }
  }
  if (!hit) return { flow: null, removeAll: false };
  return { flow: n, removeAll: n.steps.length === 0 };
}

/** board.flow.set {flow} — the whole object; null removes the key. */
export function planBoardFlowSet(text: string, raw: unknown, ctx: PlanCtx): Plan {
  if (!isRecord(raw) || !Object.prototype.hasOwnProperty.call(raw, 'flow') || raw.flow === undefined) throw errf(ErrInvalidArgs, 'flow is required (null removes it)');
  for (const k of Object.keys(raw)) if (k !== 'flow') throw errf(ErrInvalidArgs, `args: unknown field "${k}"`);
  const b = needBoard(text, ctx);
  const plan: Plan = { edits: [] };
  if (raw.flow === null) {
    planBoardFlowMeta(text, ctx, plan, null);
    plan.result = { flow: null };
    return plan;
  }
  const { lanes } = boardLanes(b);
  const f = normalizeBoardFlow(raw.flow, lanes);
  planBoardFlowMeta(text, ctx, plan, f);
  plan.result = { flow: boardFlowValue(f), columns: boardFlowColumns(f, lanes) };
  return plan;
}
