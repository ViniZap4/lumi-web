// Projects v2 pure parsing (docs/SPEC-PROJECTS-V2 §4, §6.1), port of
// go/ops/projects2.go: the registries, the filter grammar and the
// quick-capture line. No book, no links: the project view imports this
// (small) module; the planners (projects2.ts) import it too.

import { ErrInvalidArgs, errf, trimSpace, type IssueStatus, type IssueType, type PlanCtx, type ProjectsConfig } from './core.ts';
import { foldStatus } from '@lumi/lfm/status';
import { validateIssueFlow } from './flow.ts';

const foldName = foldStatus;
const reColor = /^(ink|muted)$|^(primary|secondary|accent|success|warning|danger|info)(-strong)?$|^[1-6]$/; // SPEC-CORES-TIPOS §2 tones

// ---- configuration ---------------------------------------------------------

export const CatBacklog = 'backlog';
export const CatTodo = 'todo';
export const CatActive = 'active';
export const CatDone = 'done';
export const CatCanceled = 'canceled';

export function defaultIssueStatuses(): IssueStatus[] {
  return [
    { id: 'backlog', name: 'Backlog', category: CatBacklog, default: true },
    { id: 'todo', name: 'A fazer', category: CatTodo },
    { id: 'doing', name: 'Fazendo', category: CatActive },
    { id: 'review', name: 'Revisão', category: CatActive },
    { id: 'done', name: 'Feito', category: CatDone },
    { id: 'canceled', name: 'Cancelado', category: CatCanceled },
  ];
}

export function defaultIssueTypes(): IssueType[] {
  return [
    { id: 'epic', name: 'Épico', level: 0 },
    { id: 'feature', name: 'Feature', level: 1 },
    { id: 'task', name: 'Tarefa', level: 2, default: true },
    { id: 'bug', name: 'Bug', level: 2 },
    { id: 'chore', name: 'Manutenção', level: 2 },
  ];
}

const reRegID = /^[a-z0-9-]{1,24}$/;
const runes = (s: string): number => Array.from(s).length;

function badToken(s: string, max: number): boolean {
  if (runes(s) > max) return true;
  for (const ch of s) {
    const r = ch.codePointAt(0)!;
    if (r < 0x20 || r === 0x7f) return true;
  }
  return false;
}

function validRegEntry(id: string, name: string, icon?: string, tone?: string): string {
  if (!reRegID.test(id)) return `invalid id ${JSON.stringify(id)} (a-z, 0-9, -; 1 to 24 characters)`;
  const n = runes(name);
  if (n === 0 || n > 40 || badToken(name, 40)) return `the name of ${id} has 1 to 40 characters and no control characters`;
  if (icon && badToken(icon, 16)) return `invalid icon on ${id}`;
  if (tone && !reColor.test(tone)) return `invalid tone on ${id}`;
  return '';
}

/** `issue_statuses` validation (§4.1); '' when valid. */
export function validateIssueStatuses(list: IssueStatus[] | null): string {
  list ??= [];
  if (list.length < 2 || list.length > 12) return 'issue_statuses needs 2 to 12 entries';
  const seen = new Set<string>();
  let todo = 0;
  let done = 0;
  let def = 0;
  for (const s of list) {
    const m = validRegEntry(s.id, s.name, s.icon, s.tone);
    if (m) return m;
    if (seen.has(s.id)) return 'duplicate id ' + s.id;
    seen.add(s.id);
    switch (s.category) {
      case CatBacklog:
      case CatActive:
      case CatCanceled:
        break;
      case CatTodo:
        todo++;
        break;
      case CatDone:
        done++;
        break;
      default:
        return `unknown category ${JSON.stringify(s.category)} on ${s.id}`;
    }
    if (s.default) def++;
  }
  if (todo === 0 || done === 0) return 'issue_statuses needs a todo and a done entry';
  if (def !== 1) return 'exactly one status is the default';
  const flow = validateIssueFlow(list);
  if (flow) return 'invalid flow: ' + flow;
  return '';
}

/** `issue_types` validation (§4.2); '' when valid. */
export function validateIssueTypes(list: IssueType[] | null): string {
  list ??= [];
  if (list.length < 1 || list.length > 12) return 'issue_types needs 1 to 12 entries';
  const seen = new Set<string>();
  let def = 0;
  for (const t of list) {
    const m = validRegEntry(t.id, t.name, t.icon, t.tone);
    if (m) return m;
    if (seen.has(t.id)) return 'duplicate id ' + t.id;
    seen.add(t.id);
    if (!Number.isInteger(t.level) || t.level < 0 || t.level > 3) return `the level of ${t.id} is 0 to 3`;
    if (t.default) def++;
  }
  if (def !== 1) return 'exactly one type is the default';
  return '';
}

export function categoryOpen(cat: string): boolean {
  return cat === CatBacklog || cat === CatTodo || cat === CatActive;
}

export function categoryClosed(cat: string): boolean {
  return cat === CatDone || cat === CatCanceled;
}

/** Counts of raw values whose id is being removed (409 `in_use`). */
export function registryInUse(rawValues: string[], removed: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  const gone = new Set(removed);
  for (const v of rawValues) if (gone.has(v)) out[v] = (out[v] ?? 0) + 1;
  return out;
}

/** Every question the planners and readers ask of the two registries. */
export class IssueRegistry {
  constructor(
    readonly statuses: IssueStatus[],
    readonly types: IssueType[],
    /** `issues.labels` (§4.3): canonical spelling, tone and picker order. */
    readonly labels: IssueLabel[] = [],
  ) {}

  /** The registry entry of a tag (case and accents folded), if any. */
  label(v: string): IssueLabel | undefined {
    const f = foldName(v);
    return f === '' ? undefined : this.labels.find((l) => foldName(l.id) === f);
  }

  status(v: string): IssueStatus | undefined {
    v = trimSpace(v);
    for (const s of this.statuses) if (s.id === v) return s;
    const f = foldStatus(v);
    if (f === '') return undefined;
    return this.statuses.find((s) => s.id === f || foldStatus(s.name) === f);
  }

  defaultStatus(): IssueStatus {
    return this.statuses.find((s) => s.default) ?? this.statuses[0];
  }

  firstOf(cat: string): IssueStatus | undefined {
    return this.statuses.find((s) => s.category === cat);
  }

  /** An unknown id reads as todo (known false: shown raw under "Outros"). */
  category(v: string): { cat: string; known: boolean } {
    const s = this.status(v);
    return s ? { cat: s.category, known: true } : { cat: CatTodo, known: false };
  }

  type(v: string): IssueType | undefined {
    v = trimSpace(v);
    for (const t of this.types) if (t.id === v) return t;
    const f = foldStatus(v);
    if (f === '') return undefined;
    return this.types.find((t) => t.id === f || foldStatus(t.name) === f);
  }

  defaultType(): IssueType {
    return this.types.find((t) => t.default) ?? this.types[0];
  }

  /** An unknown type reads with the default type's level (a leaf). */
  level(v: string): { level: number; known: boolean } {
    const t = this.type(v);
    return t ? { level: t.level, known: true } : { level: this.defaultType().level, known: false };
  }
}

/** The registry of two lists (defaults where empty), or the validation message. */
export function newIssueRegistry(statuses?: IssueStatus[] | null, types?: IssueType[] | null, labels?: IssueLabel[] | null): { reg: IssueRegistry } | { error: string } {
  const ss = statuses && statuses.length ? statuses : defaultIssueStatuses();
  const ts = types && types.length ? types : defaultIssueTypes();
  let m = validateIssueStatuses(ss);
  if (m) return { error: 'ctx.issue_statuses: ' + m };
  m = validateIssueTypes(ts);
  if (m) return { error: 'ctx.issue_types: ' + m };
  const ls = labels ?? [];
  if (validateIssueLabels(ls) !== '') return { error: 'ctx.issue_labels: ' + validateIssueLabels(ls) };
  return { reg: new IssueRegistry(ss, ts, ls) };
}

export function issueRegistry(ctx: PlanCtx): IssueRegistry {
  const r = newIssueRegistry(ctx.issueStatuses, ctx.issueTypes);
  if ('error' in r) throw errf(ErrInvalidArgs, r.error);
  return r.reg;
}

export function model2(cfg: ProjectsConfig | null | undefined): boolean {
  return !!cfg && cfg.model === 2;
}

// ---- the filter grammar (§6.1) ---------------------------------------------

export interface QueryTerm {
  field: string;
  values: string[];
  negate?: boolean;
}

export interface Query {
  terms: QueryTerm[];
  text?: string[];
}

const queryFields = new Set(['type', 'status', 'project', 'assignee', 'cycle', 'release', 'parent', 'label', 'priority', 'due']);

/** Splits on sep outside double quotes, keeping the quotes. */
function splitQuoted(s: string, sep: (c: string) => boolean): string[] {
  const out: string[] = [];
  let cur = '';
  let inq = false;
  for (const c of s) {
    if (c === '"') {
      inq = !inq;
      cur += c;
    } else if (!inq && sep(c)) {
      if (cur !== '') {
        out.push(cur);
        cur = '';
      }
    } else cur += c;
  }
  if (cur !== '') out.push(cur);
  return out;
}

const unquote = (s: string): string => s.replaceAll('"', '');
const isSpace = (c: string): boolean => c === ' ' || c === '\t' || c === '\n';

/** Never fails: an unknown field or an empty value is a bare word. */
export function parseQuery(s: string): Query {
  const q: Query = { terms: [] };
  for (const tok of splitQuoted(s, isSpace)) {
    // `#tag` is an alias of `label:tag`, `-#tag` of `label:!tag` (§6.1)
    const neg = tok.startsWith('-#');
    if ((tok.startsWith('#') || neg) && tok.length > 1 + (neg ? 1 : 0)) {
      const t: QueryTerm = { field: 'label', values: [] };
      if (neg) t.negate = true;
      for (const v of splitQuoted(tok.slice(neg ? 2 : 1), (c) => c === ',')) {
        let u = unquote(v);
        if (u.startsWith('#')) u = u.slice(1);
        if (u !== '') t.values.push(u);
      }
      if (t.values.length > 0) {
        q.terms.push(t);
        continue;
      }
    }
    const ci = tok.indexOf(':');
    const field = (ci >= 0 ? tok.slice(0, ci) : tok).toLowerCase();
    let rest = ci >= 0 ? tok.slice(ci + 1) : '';
    if (ci < 0 || !queryFields.has(field) || field.includes('"') || rest === '') {
      const w = unquote(tok);
      if (w !== '') (q.text ??= []).push(w);
      continue;
    }
    const t: QueryTerm = { field, values: [] };
    if (rest.startsWith('!')) {
      t.negate = true;
      rest = rest.slice(1);
    }
    for (const v of splitQuoted(rest, (c) => c === ',')) {
      const u = unquote(v);
      if (u !== '') t.values.push(u);
    }
    if (t.values.length === 0) {
      const w = unquote(tok);
      if (w !== '') (q.text ??= []).push(w);
      continue;
    }
    q.terms.push(t);
  }
  return q;
}

export const hasField = (q: Query, f: string): boolean => q.terms.some((t) => t.field === f);

// ---- the capture line (§6.1) -----------------------------------------------

export interface Capture {
  title: string;
  type?: string;
  assignee?: string;
  priority?: string;
  labels: string[];
  projects: string[];
  parent?: string;
  est?: number;
  warnings: string[];
}

const rePrioToken = /^p[0-3]$/;
const reKeyArg = /^[A-Za-z][A-Za-z0-9]*-[0-9]+$/;
const reYAMLNum = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/;

function containsFold(xs: string[], x: string): boolean {
  return xs.some((y) => foldName(y) === foldName(x));
}

function matchTypePrefix(types: IssueType[], v: string): string {
  const f = foldName(v);
  if (f === '') return '';
  for (const t of types) if (t.id === f || foldName(t.name) === f) return t.id;
  let hit = '';
  for (const t of types) {
    if (t.id.startsWith(f)) {
      if (hit !== '') return '';
      hit = t.id;
    }
  }
  return hit;
}

/** `!bug Crash ao abrir canvas @ana p1 #sync +Web >LUMI-3 ~5`; a `\` keeps a token literal. */
export function parseCapture(line: string, types?: IssueType[] | null): Capture {
  const ts = types && types.length ? types : defaultIssueTypes();
  const c: Capture = { title: '', labels: [], projects: [], warnings: [] };
  const title: string[] = [];
  for (const tok of splitQuoted(line, isSpace)) {
    if (tok.startsWith('\\') && tok.length > 1) {
      title.push(unquote(tok.slice(1)));
      continue;
    }
    const h = tok[0];
    const rest = tok.slice(1);
    if (tok.length > 1 && h === '!') {
      const id = matchTypePrefix(ts, rest);
      if (id === '') {
        c.warnings.push('unknown_type:' + rest);
        title.push(tok);
        continue;
      }
      c.type = id;
    } else if (tok.length > 1 && h === '@') c.assignee = rest;
    else if (rePrioToken.test(tok)) c.priority = tok;
    else if (tok.length > 1 && h === '#') {
      if (!containsFold(c.labels, rest)) c.labels.push(rest);
    } else if (tok.length > 1 && h === '+') {
      const p = trimSpace(unquote(rest));
      if (p !== '') {
        if (!containsFold(c.projects, p)) c.projects.push(p);
      } else title.push(tok);
    } else if (tok.length > 1 && h === '>') {
      if (reKeyArg.test(rest)) c.parent = rest;
      else {
        c.warnings.push('bad_parent:' + rest);
        title.push(tok);
      }
    } else if (tok.length > 1 && h === '~') {
      const f = Number(rest);
      if (reYAMLNum.test(rest) && Number.isFinite(f) && f >= 0) c.est = f;
      else {
        c.warnings.push('bad_estimate:' + rest);
        title.push(tok);
      }
    } else title.push(unquote(tok));
  }
  c.title = title.join(' ');
  return c;
}


// ---- labels (tags) registry (§4.3) -----------------------------------------

/** One entry of `issues.labels`: an id and an optional palette tone name (never hex). */
export interface IssueLabel {
  id: string;
  color?: string;
}

const reLabelColor = /^([1-6]|[a-z][a-z0-9-]{0,31})$/;

/** `issues.labels` validation; '' when valid. */
export function validateIssueLabels(list: IssueLabel[] | null): string {
  list ??= [];
  if (list.length > 200) return 'issues.labels has at most 200 entries';
  const seen = new Set<string>();
  for (const l of list) {
    const n = runes(l.id);
    if (n === 0 || n > 32 || badToken(l.id, 32) || /[ \t#,:"]/.test(l.id)) return 'invalid label id ' + JSON.stringify(l.id);
    const f = foldName(l.id);
    if (seen.has(f)) return 'duplicate label ' + l.id;
    seen.add(f);
    if (l.color && !reLabelColor.test(l.color)) return `invalid colour on ${l.id} (a palette tone name or 1 to 6, not hex)`;
  }
  return '';
}

/** Spells each label as the registry does (case and accents folded); no duplicates. */
export function canonLabels(labels: string[], reg: IssueLabel[]): string[] {
  const out: string[] = [];
  for (let l of labels) {
    const e = reg.find((x) => foldName(x.id) === foldName(l));
    if (e) l = e.id;
    if (!containsFold(out, l)) out.push(l);
  }
  return out;
}

/** parseCapture whose `#tag` tokens are spelled as the book's label registry spells them. */
export function parseCaptureLabels(line: string, types?: IssueType[] | null, labels: IssueLabel[] = []): Capture {
  const c = parseCapture(line, types);
  c.labels = canonLabels(c.labels, labels);
  return c;
}
