// Frontmatter (note.meta.set; SPEC-OPS §4.3), port of go/ops meta.go.
// Frontmatter is outside the CRDT: on the server the executor applies a
// MetaPatch through PATCH meta. For whole files (inline mode) the patch
// is lowered into minimal edits of the YAML block, preserving every
// other key and its order.

import {
  ErrImmutable,
  ErrInvalidArgs,
  eolOf,
  errf,
  goCompare,
  goJSONString,
  isoDate,
  isRecord,
  registerFrontmatterReader,
  splitLinesK,
  trimRight,
  trimSet,
  trimSpace,
  utf8Len,
  type PlanCtx,
} from './core.ts';
import { diffRange, mergeTouching, normalize, type Edit } from './edits.ts';

/** A frontmatter change (per-key last-writer-wins). */
export interface MetaPatch {
  set?: Record<string, unknown>;
  unset?: string[];
}

export function metaEmpty(m: MetaPatch | null | undefined): boolean {
  return !m || (Object.keys(m.set ?? {}).length === 0 && (m.unset ?? []).length === 0);
}

/** The allow-list for note.meta.set. */
export const META_KEYS: ReadonlySet<string> = new Set([
  'title', 'tags', 'lumi', 'status', 'due', 'start', 'end', 'goal', 'capacity', 'key', 'owner', 'assignee',
  'workflow', 'lumi-wip', 'lumi-view', 'cadence', 'kanban-plugin',
  // SPEC-PROJECTS (milestones, epics, issues, table views)
  'milestone', 'epic', 'sprint', 'priority', 'labels', 'target', 'color', 'est', 'columns',
  // SPEC-DATES §1 (note dates)
  'scheduled', 'date', 'remind', 'recurrence',
  // SPEC-PROJECTS-V2 §3 (issues as notes, projects as views); `type` on an
  // issue is checked against the book's issue types (note.meta.set, 1.10.0)
  'type', 'projects', 'parent', 'rank', 'cycle', 'release', 'closed_at', 'aliases', 'scope', 'filter', 'released_at',
  // 1.8.0: project rules (§3.6) and the retired key of a released issue (§7.1)
  'rules', 'released_key',
  // 1.9.0: the stage history and the note-board flow (SPEC-QUADRO-VIVO §5, §2.2)
  'trail', 'lumi-flow',
  // 1.13.0: the cycles cycle.close carried an issue out of (op-owned, SPEC-PROJECTS-V2 §3.3)
  'carried',
  // written only by project.migrate (SPEC-PROJECTS-V2 §9)
  'legacy', 'legacy_key', 'legacy_workflow',
]);

/** Keys no op may change. */
export const IMMUTABLE_KEYS: ReadonlySet<string> = new Set(['id', 'created_at']);

/** Keys that never show as property rows and are never user property keys:
 *  identity, derived (`updated_at`), op-owned and structural keys
 *  (lumi-spec props.go hiddenKeys; `lumi-*` is refused by prefix). */
export const HIDDEN_PROP_KEYS: ReadonlySet<string> = new Set([
  'id', 'title', 'lumi', 'key', 'rank', 'trail', 'carried', 'closed_at', 'released_at', 'released_key', 'created_at', 'updated_at', 'scope', 'filter',
  'rules', 'legacy', 'legacy_key', 'legacy_workflow', 'kanban-plugin', 'columns', 'workflow', 'cadence', 'lumi-wip', 'lumi-view', 'lumi-flow',
]);

const reUserPropKey = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/;
const YAML_WORDS = new Set(['true', 'false', 'yes', 'no', 'on', 'off', 'null', 'y', 'n']);

/** A user property key (1.11.0, SPEC-PROPRIEDADES §5): outside the
 *  allow-list, ASCII (the unquoted form the scanner finds again), not
 *  lumi's namespace, not immutable, not a key lumi derives or hides
 *  (`updated_at`, HIDDEN_PROP_KEYS), not a YAML keyword. Port of Go
 *  `UserPropKey`. */
export function userPropKey(k: string): boolean {
  if (META_KEYS.has(k) || IMMUTABLE_KEYS.has(k) || HIDDEN_PROP_KEYS.has(k) || !reUserPropKey.test(k)) return false;
  const l = k.toLowerCase();
  if (l === 'lumi' || l.startsWith('lumi-') || l.startsWith('lumi_') || l.startsWith('lumi.')) return false;
  return !YAML_WORDS.has(l);
}

export const reFMOpen = /^---[ \t]*$/;
export const reFMClose = /^(?:---|\.\.\.)[ \t]*$/;

export interface FMBlock {
  ok: boolean;
  start: number;
  end: number;
  bodyStart: number;
  closeStart: number;
  eol: string;
}

export function findFrontmatter(t: string): FMBlock {
  const ls = splitLinesK(t);
  const none: FMBlock = { ok: false, start: 0, end: 0, bodyStart: 0, closeStart: 0, eol: eolOf(t) };
  if (!ls.length || !reFMOpen.test(ls[0].s)) return none;
  for (let j = 1; j < ls.length; j++) {
    if (reFMClose.test(ls[j].s)) return { ok: true, start: 0, end: ls[j].end, bodyStart: ls[0].end, closeStart: ls[j].start, eol: eolOf(t) };
  }
  return none;
}

export interface FMKey {
  key: string;
  start: number;
  end: number;
}

export const reTopKey = /^([A-Za-z0-9_][A-Za-z0-9_.-]*|"[^"]*"|'[^']*'):(?:[ \t]|$)/;

export function fmKeys(t: string, b: FMBlock): FMKey[] {
  const out: FMKey[] = [];
  for (const l of splitLinesK(t.slice(0, b.closeStart))) {
    if (l.start < b.bodyStart) continue;
    const m = reTopKey.exec(l.s);
    if (m) {
      out.push({ key: trimSet(m[1], `"'`), start: l.start, end: l.end });
      continue;
    }
    if (out.length && (l.s.startsWith(' ') || l.s.startsWith('\t') || l.s.startsWith('- ') || l.s === '-')) out[out.length - 1].end = l.end;
  }
  return out;
}

/** Parses the simple YAML shapes lumi writes (unknown shapes come back
 *  as their raw string). null when there is no frontmatter. */
export function readFrontmatter(t: string): Record<string, unknown> | null {
  const b = findFrontmatter(t);
  if (!b.ok) return null;
  const out: Record<string, unknown> = {};
  for (const k of fmKeys(t, b)) out[k.key] = parseYAMLValue(t.slice(k.start, k.end));
  return out;
}

function parseYAMLValue(block: string): unknown {
  const lines = trimRight(block, '\r\n').replaceAll('\r\n', '\n').split('\n');
  const first = lines[0];
  const i = first.indexOf(':');
  const inline = trimSpace(first.slice(i + 1));
  if (inline !== '') return parseYAMLScalar(inline);
  let list: unknown[] | null = null;
  const m: Record<string, unknown> = {};
  let n = 0;
  for (const l of lines.slice(1)) {
    const s = trimSpace(l);
    if (s === '') continue;
    if (s.startsWith('- ') || s === '-') {
      (list ??= []).push(parseYAMLScalar(trimSpace(s.slice(1))));
      continue;
    }
    const j = s.indexOf(':');
    if (j > 0) {
      const k = trimSet(trimSpace(s.slice(0, j)), `"'`);
      m[k] = parseYAMLScalar(trimSpace(s.slice(j + 1)));
      n++;
    }
  }
  if (list) return list;
  if (n > 0) return m;
  return null;
}

const reYAMLNum = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/;
const reYAMLPlain = /^[\p{L}\p{N}_][\p{L}\p{N}_ ./()+-]*$/u;

function parseYAMLScalar(s: string): unknown {
  const c = s.indexOf(' #');
  if (c >= 0 && !s.startsWith('"') && !s.startsWith("'")) s = trimSpace(s.slice(0, c));
  if (s === '' || s === '~' || s === 'null') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s.startsWith('"')) {
    try {
      const v = JSON.parse(s);
      if (typeof v === 'string') return v;
    } catch {
      /* raw */
    }
    return s;
  }
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) return s.slice(1, -1).replaceAll("''", "'");
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = trimSpace(s.slice(1, -1));
    if (inner === '') return [];
    return splitFlowItems(inner).map((p) => parseYAMLScalar(trimSpace(p)));
  }
  if (s.startsWith('{') && s.endsWith('}') && !s.startsWith('{{')) {
    // a flow map (`{Revisão: [Concluído, Reprovado]}`); anything that is
    // not `key: value` pairs stays the plain string it was
    const inner = trimSpace(s.slice(1, -1));
    const out: Record<string, unknown> = {};
    if (inner === '') return out;
    for (const p of splitFlowItems(inner)) {
      const kv = splitFlowPair(trimSpace(p));
      if (!kv) return s;
      out[kv[0]] = parseYAMLScalar(kv[1]);
    }
    return out;
  }
  if (reYAMLNum.test(s)) return Number(s);
  return s;
}

/** The inside of a flow collection split at its top-level commas: commas
 *  inside nested [..] / {..} and quoted scalars stay (`[ [A], [B, C] ]` is
 *  two items, SPEC-QUADRO-VIVO §2.2). Port of spec/go/ops/meta.go. */
export function splitFlowItems(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  let quote = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === '\\' && quote === '"' && i + 1 < s.length) i++;
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'") {
      if (trimSpace(s.slice(start, i)) === '') quote = c;
    } else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') {
      if (depth > 0) depth--;
    } else if (c === ',' && depth === 0) {
      out.push(s.slice(start, i));
      start = i + 1;
    }
  }
  out.push(s.slice(start));
  return out;
}

/** A flow-map entry `key: value` split at its first top-level `: ` (or a
 *  trailing `:`); the key may be quoted. null: not a pair. */
function splitFlowPair(s: string): [string, string] | null {
  let quote = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === quote) quote = '';
    } else if ((c === '"' || c === "'") && i === 0) quote = c;
    else if (c === '[' || c === '{') return null;
    else if (c === ':' && (i + 1 === s.length || s[i + 1] === ' ' || s[i + 1] === '\t')) {
      let k = trimSpace(s.slice(0, i));
      if (k === '') return null;
      const kv = parseYAMLScalar(k);
      if (typeof kv === 'string') k = kv;
      return [k, trimSpace(s.slice(i + 1))];
    }
  }
  return null;
}

function isYAMLKeyword(s: string): boolean {
  return ['true', 'false', 'yes', 'no', 'on', 'off', 'null', '~', 'y', 'n'].includes(s.toLowerCase());
}

export function yamlString(s: string): string {
  // a note path (`Projetos/Web.md`, the written form of a reference,
  // SPEC-PROJECTS-V2 §3.4) is always double-quoted
  if (reYAMLPlain.test(s) && !s.endsWith(' ') && !reYAMLNum.test(s) && !isYAMLKeyword(s) && !isoDate(s) && !s.toLowerCase().endsWith('.md')) return s;
  if (isoDate(s)) return s; // dates stay plain
  return goJSONString(s);
}

function yamlScalar(v: unknown): string | null {
  if (typeof v === 'string') return yamlString(v);
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'number') return jsNumber(v);
  return null;
}

/** Renders `key: value` lines (eol after each line), or null for an
 *  unsupported value. */
export function renderMetaKey(key: string, v: unknown, eol: string): string | null {
  let k = key;
  if (!reTopKey.test(k + ': ')) k = goJSONString(k);
  const s = yamlScalar(v);
  if (s != null) return k + ': ' + s + eol;
  if (Array.isArray(v)) {
    if (!v.length) return k + ': []' + eol;
    let out = k + ':' + eol;
    for (const it of v) {
      const x = yamlScalar(it);
      if (x == null) return null;
      out += '  - ' + x + eol;
    }
    return out;
  }
  if (isRecord(v)) {
    const keys = Object.keys(v).sort(goCompare);
    if (!keys.length) return k + ': {}' + eol;
    let out = k + ':' + eol;
    for (const mk of keys) {
      const x = yamlScalar(v[mk]);
      if (x == null) return null;
      out += '  ' + yamlString(mk) + ': ' + x + eol;
    }
    return out;
  }
  return null;
}

export function validateMetaPatch(p: MetaPatch): void {
  const set = p.set ?? {};
  const unset = p.unset ?? [];
  const keys = Object.keys(set);
  if (keys.length + unset.length === 0) throw errf(ErrInvalidArgs, 'empty meta patch');
  if (keys.length > 64) throw errf(ErrInvalidArgs, 'at most 64 keys');
  let size = 0;
  for (const k of keys) {
    if (IMMUTABLE_KEYS.has(k)) throw errf(ErrImmutable, `${k} is immutable`);
    if (!META_KEYS.has(k) && !userPropKey(k)) throw errf(ErrInvalidArgs, `key "${k}" is not allowed`);
    const v = set[k];
    if (!META_KEYS.has(k) && v !== null && typeof v === 'object' && !Array.isArray(v)) throw errf(ErrInvalidArgs, `unsupported value for "${k}"`);
    const s = renderMetaKey(k, set[k], '\n');
    if (s == null) throw errf(ErrInvalidArgs, `unsupported value for "${k}"`);
    size += utf8Len(s);
  }
  if (size > 4096) throw errf(ErrInvalidArgs, 'meta values exceed 4 KB');
  for (const k of unset) {
    if (IMMUTABLE_KEYS.has(k)) throw errf(ErrImmutable, `${k} is immutable`);
    if (!META_KEYS.has(k) && !userPropKey(k)) throw errf(ErrInvalidArgs, `key "${k}" is not allowed`);
    if (Object.prototype.hasOwnProperty.call(set, k)) throw errf(ErrInvalidArgs, `key "${k}" both set and unset`);
  }
}

/** Lowers a patch into edits of t's frontmatter. */
export function planMetaInline(t: string, p: MetaPatch): Edit[] {
  const b = findFrontmatter(t);
  const eol = b.eol;
  const set = p.set ?? {};
  const keys = Object.keys(set).sort(goCompare);
  if (!b.ok) {
    if (!keys.length) return [];
    let s = '---' + eol;
    for (const k of keys) s += renderMetaKey(k, set[k], eol) ?? '';
    s += '---' + eol;
    return [{ from: 0, to: 0, insert: s }];
  }
  const existing = new Map<string, FMKey>();
  for (const k of fmKeys(t, b)) if (!existing.has(k.key)) existing.set(k.key, k);
  const edits: Edit[] = [];
  let appended = '';
  for (const k of keys) {
    let s = renderMetaKey(k, set[k], eol) ?? '';
    const ek = existing.get(k);
    if (ek) {
      const cur = t.slice(ek.start, ek.end);
      if (!cur.endsWith('\n') && s.endsWith(eol)) s = s.slice(0, s.length - eol.length);
      const e = diffRange(cur, s, ek.start);
      if (e) edits.push(e);
      continue;
    }
    appended += s;
  }
  for (const k of p.unset ?? []) {
    const ek = existing.get(k);
    if (ek) edits.push({ from: ek.start, to: ek.end, insert: '' });
  }
  if (appended) {
    let at = b.bodyStart;
    for (const l of splitLinesK(t.slice(0, b.closeStart))) {
      if (l.start >= b.bodyStart && trimSpace(l.s) !== '') at = l.end;
    }
    edits.push({ from: at, to: at, insert: appended });
  }
  return normalize(t, mergeTouching(edits));
}

/** The patch restoring the keys p touches to cur's values. */
export function metaInverse(cur: Record<string, unknown> | null | undefined, p: MetaPatch): MetaPatch {
  const c = cur ?? {};
  const set: Record<string, unknown> = {};
  const unset: string[] = [];
  const has = (k: string) => Object.prototype.hasOwnProperty.call(c, k);
  for (const k of Object.keys(p.set ?? {})) {
    if (has(k)) set[k] = c[k];
    else unset.push(k);
  }
  for (const k of p.unset ?? []) if (has(k)) set[k] = c[k];
  unset.sort(goCompare);
  const inv: MetaPatch = {};
  if (Object.keys(set).length) inv.set = set;
  if (unset.length) inv.unset = unset;
  return inv;
}

/** The note's frontmatter in either mode. */
export function currentMeta(t: string, ctx: PlanCtx): Record<string, unknown> | null {
  if (ctx.inline()) return readFrontmatter(t);
  return ctx.meta;
}

/** A plan's mutable parts that withMeta folds into. */
export interface PlanParts {
  edits: Edit[];
  meta?: MetaPatch;
}

/** Folds a meta patch into a plan according to the mode. */
export function withMeta(t: string, ctx: PlanCtx, plan: PlanParts, p: MetaPatch): void {
  if (metaEmpty(p)) return;
  if (ctx.inline()) {
    plan.edits.push(...planMetaInline(t, p));
    return;
  }
  plan.meta = p;
}

/** Number#toString / JSON.stringify formatting (the Go planner emulates
 *  this; here it is native). NaN and ±Infinity are `null`. */
export function jsNumber(f: number): string {
  if (!Number.isFinite(f)) return 'null';
  if (f === 0) return '0';
  return String(f);
}

registerFrontmatterReader(readFrontmatter);
