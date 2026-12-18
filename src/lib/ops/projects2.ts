// Projects v2 (docs/SPEC-PROJECTS-V2.md), the read side, port of
// go/ops/projects2.go + projects2_views.go (issue.list): registries (§4),
// issue rows read from frontmatter (§3), reference resolution (§3.4), the
// parent tree with its level rule (§4.2), the filter grammar and the
// quick-capture line (§6.1). Writes on bound books are planned by the
// executor (§7), not here. Nothing reads a clock or a file.

import {
  ErrInvalidArgs,
  ErrUnsupportedModel,
  addDaysISO,
  argIntPtr,
  argStr,
  argBool,
  argsObj,
  errf,
  goCompare,
  isoDate,
  trimSpace,
  type IssueStatus,
  type IssueType,
  type PlanCtx,
  type ProjectsConfig,
} from './core.ts';
import { LinkIndex, linkFiles, linkStem, unescapeMD } from './links.ts';
import { foldStatus } from '@lumi/lfm/status';
import { noteMeta, type MultiPlanner } from './multi.ts';
import type { MultiIn } from './plan.ts';
import { metaNumber, metaString, percent, pmTitle, reRefMD, reRefWiki, round2, stringList, issueKeyOf } from './projects.ts';
import { rankCompare, splitKey, validRank } from './rank.ts';
import { CatBacklog, CatActive, CatCanceled, CatDone, CatTodo, categoryClosed, categoryOpen, hasField, issueRegistry, parseQuery, IssueRegistry, type Query } from './projects2-parse.ts';

export * from './projects2-parse.ts';

type Meta = Record<string, unknown>;
type Inp = Required<MultiIn>;

// ---- the book model --------------------------------------------------------

export const RefOK = 'ok';
export const RefStale = 'stale';
export const RefAmbiguous = 'ambiguous';
export const RefBroken = 'broken';

export interface Ref {
  path?: string;
  state: string;
}

interface LumiNote {
  path: string;
  stem: string;
  title: string;
  aliases: string[];
  meta: Meta;
  overall: boolean;
}

interface KindIndex {
  notes: LumiNote[];
  ix: LinkIndex;
  keys: Map<string, LumiNote[]>;
}

export interface IssueRow {
  path: string;
  key: string;
  title: string;
  typ: string;
  status: string;
  category: string;
  priority: string;
  assignee: string;
  due: string;
  start: string;
  closedAt: string;
  rank: string;
  est: number | null;
  labels: string[];
  projectsRaw: string[];
  parentRaw: string;
  cycleRaw: string;
  releaseRaw: string;
  meta: Meta;
  projects: string[];
  parent: Ref | null;
  cycle: Ref | null;
  rel: Ref | null;
  treeParent: IssueRow | null;
  level: number;
  levelKnown: boolean;
  statusKnown: boolean;
  typeKnown: boolean;
  dupKey: boolean;
  incomplete: boolean;
  broken: boolean;
  stale: boolean;
  brokenParent: boolean;
}

const reKeyToken = /^([A-Za-z][A-Za-z0-9]*-[0-9]+)(?:\s|$)/;
const foldName = foldStatus;

const KINDS = ['issue', 'project', 'cycle', 'release', 'epic', 'milestone'] as const;

/** A plain value that ends in `.md` or holds a `/` is a book-relative path (§3.4). */
export function isPathRef(v: string): boolean {
  return v.includes('/') || v.toLowerCase().endsWith('.md');
}

export class Book {
  rows: IssueRow[] = [];
  byPath = new Map<string, IssueRow>();
  kinds = new Map<string, KindIndex>();
  maxN = 0;
  readonly today: string;

  constructor(
    readonly inp: Inp,
    readonly ctx: PlanCtx,
    readonly reg: IssueRegistry,
  ) {
    this.today = ctx.today();
    const paths = Object.keys(inp.notes).sort(goCompare);
    const byKind: Record<string, LumiNote[]> = {};
    for (const p of paths) {
      if (!p.endsWith('.md')) continue;
      const meta = noteMeta(inp.notes[p], ctx);
      // a released key stays retired whatever the note became (§7.1)
      const rk = metaString(meta, 'released_key');
      if (rk !== '' && keyNumber(rk) > this.maxN) this.maxN = keyNumber(rk);
      const kind = typeof meta.lumi === 'string' ? meta.lumi : '';
      if (!(KINDS as readonly string[]).includes(kind)) continue;
      const tf = ctx.templatesFolder();
      if (p === tf || p.startsWith(tf + '/')) continue; // a `lumi:` note in the templates folder is a template (§3.5)
      const ln: LumiNote = { path: p, stem: linkStem(p), meta, title: pmTitle(p, meta), aliases: stringList(meta.aliases), overall: kind === 'project' && metaString(meta, 'scope') === 'all' };
      (byKind[kind] ??= []).push(ln);
    }
    for (const k of KINDS) {
      const notes = byKind[k] ?? [];
      const keys = new Map<string, LumiNote[]>();
      if (k === 'issue') {
        for (const n of notes) {
          const key = metaString(n.meta, 'key');
          if (key !== '') keys.set(key, [...(keys.get(key) ?? []), n]);
        }
      }
      this.kinds.set(k, { notes, ix: new LinkIndex(notes.map((n) => n.path)), keys });
    }
    for (const ln of byKind.issue ?? []) {
      const r = this.readIssue(ln);
      this.rows.push(r);
      this.byPath.set(r.path, r);
    }
    this.resolveRows();
    this.rows.sort((a, b) => rankCompare({ path: a.path, key: a.key, rank: a.rank }, { path: b.path, key: b.key, rank: b.rank }));
  }

  private readIssue(ln: LumiNote): IssueRow {
    const m = ln.meta;
    const r: IssueRow = {
      path: ln.path, meta: m, key: metaString(m, 'key'), title: ln.title,
      typ: metaString(m, 'type'), status: metaString(m, 'status'), category: '',
      priority: metaString(m, 'priority'), assignee: metaString(m, 'assignee'),
      due: metaString(m, 'due'), start: metaString(m, 'start'), closedAt: metaString(m, 'closed_at'),
      rank: '', est: null, labels: stringList(m.labels), projectsRaw: stringList(m.projects),
      parentRaw: metaString(m, 'parent'), cycleRaw: metaString(m, 'cycle'), releaseRaw: metaString(m, 'release'),
      projects: [], parent: null, cycle: null, rel: null, treeParent: null, level: 0,
      levelKnown: false, statusKnown: false, typeKnown: false, dupKey: false, incomplete: false, broken: false, stale: false, brokenParent: false,
    };
    if (r.status === '') {
      r.status = this.reg.defaultStatus().id;
      r.incomplete = true;
    }
    if (r.typ === '') {
      r.typ = this.reg.defaultType().id;
      r.incomplete = true;
    }
    if (metaString(m, 'title') === '') r.incomplete = true;
    const c = this.reg.category(r.status);
    r.category = c.cat;
    r.statusKnown = c.known;
    const l = this.reg.level(r.typ);
    r.level = l.level;
    r.typeKnown = l.known;
    const est = metaNumber(m, 'est');
    if (est != null) r.est = est;
    if (r.projectsRaw.length === 0) r.incomplete = true;
    const rk = metaString(m, 'rank');
    if (validRank(rk)) r.rank = rk;
    const kn = keyNumber(r.key);
    if (kn > this.maxN) this.maxN = kn;
    const fn = keyNumber(issueKeyOf(ln.path));
    if (fn > this.maxN) this.maxN = fn;
    return r;
  }

  private resolveRows(): void {
    const keyCount = new Map<string, number>();
    for (const r of this.rows) if (r.key !== '') keyCount.set(r.key, (keyCount.get(r.key) ?? 0) + 1);
    for (const r of this.rows) {
      if (r.key !== '' && (keyCount.get(r.key) ?? 0) > 1) r.dupKey = true;
      const seen = new Set<string>();
      for (const raw of r.projectsRaw) {
        const res = this.resolve('project', r.path, raw);
        if (res.state === RefBroken || res.state === RefAmbiguous) {
          r.broken = true;
          continue;
        }
        if (res.state === RefStale) r.stale = true;
        const pn = this.noteOf('project', res.path!);
        if (pn?.overall) continue; // the overview is never a membership target
        if (!seen.has(res.path!)) {
          seen.add(res.path!);
          r.projects.push(res.path!);
        }
      }
      const ref = (kind: string, raw: string): Ref | null => {
        if (raw === '') return null;
        const res = this.resolve(kind, r.path, raw);
        if (res.state === RefBroken || res.state === RefAmbiguous) r.broken = true;
        else if (res.state === RefStale) r.stale = true;
        return res;
      };
      r.parent = ref('issue', r.parentRaw);
      r.cycle = ref('cycle', r.cycleRaw);
      r.rel = ref('release', r.releaseRaw);
    }
    // level rule, then the cycle / depth walk over the level-valid edges
    const cand = new Map<IssueRow, IssueRow>();
    for (const r of this.rows) {
      if (!r.parent || !r.parent.path) continue;
      const p = this.byPath.get(r.parent.path);
      if (!p || p === r || p.level >= r.level) {
        r.brokenParent = true;
        continue;
      }
      cand.set(r, p);
    }
    for (const r of this.rows) {
      const p = cand.get(r);
      if (!p) continue;
      const visited = new Set<IssueRow>([r]);
      let cur = p;
      let steps = 1;
      let bad = false;
      for (;;) {
        if (visited.has(cur) || steps > 8) {
          bad = true;
          break;
        }
        visited.add(cur);
        const next = cand.get(cur);
        if (!next) break;
        cur = next;
        steps++;
      }
      if (bad) r.brokenParent = true;
      else r.treeParent = p;
    }
  }

  noteOf(kind: string, path: string): LumiNote | undefined {
    return this.kinds.get(kind)?.notes.find((n) => n.path === path);
  }

  /** The §3.4 chain: the link, the leading KEY, stem/title/alias folded. */
  resolve(kind: string, from: string, raw: string): Ref {
    raw = trimSpace(raw);
    if (raw === '') return { state: RefBroken };
    const ki = this.kinds.get(kind);
    if (!ki) return { state: RefBroken };
    const name = refName(raw);
    let m = reRefMD.exec(raw);
    if (m) {
      const p = ki.ix.resolveMarkdown(from, m[2]);
      if (p != null) return { path: p, state: RefOK };
    } else if ((m = reRefWiki.exec(raw))) {
      const r = ki.ix.resolve(from, m[1]);
      if (r) return r.ambiguous ? { state: RefAmbiguous } : { path: r.path, state: RefOK };
    } else if (isPathRef(raw)) {
      const r = ki.ix.resolvePath(raw);
      if (r) return r.ambiguous ? { state: RefAmbiguous } : { path: r.path, state: RefOK };
    }
    if (kind === 'issue') {
      const km = reKeyToken.exec(name);
      if (km) {
        const hits = ki.keys.get(km[1]) ?? [];
        if (hits.length === 1) return { path: hits[0].path, state: RefStale };
        if (hits.length > 1) return { state: RefAmbiguous };
      }
    }
    const f = foldName(name);
    if (f === '') return { state: RefBroken };
    const hits = ki.notes.filter((n) => foldName(n.stem) === f || foldName(n.title) === f || n.aliases.some((a) => foldName(a) === f));
    if (hits.length === 0) return { state: RefBroken };
    if (hits.length === 1) return { path: hits[0].path, state: RefStale };
    return { state: RefAmbiguous };
  }

  children(): Map<IssueRow, IssueRow[]> {
    const ch = new Map<IssueRow, IssueRow[]>();
    for (const r of this.rows) if (r.treeParent) (ch.get(r.treeParent) ?? ch.set(r.treeParent, []).get(r.treeParent)!).push(r);
    return ch;
  }

  nameMatches(kind: string, path: string, name: string): boolean {
    const n = this.noteOf(kind, path);
    if (!n) return false;
    const f = foldName(name);
    return foldName(n.stem) === f || foldName(n.title) === f || n.aliases.some((a) => foldName(a) === f);
  }

  /** current: the first active cycle, else the one holding today; next after it. */
  currentCycles(): { current: string; next: string } {
    const cs = this.kinds
      .get('cycle')!
      .notes.map((n) => ({ path: n.path, start: metaString(n.meta, 'start'), end: metaString(n.meta, 'end'), status: foldName(metaString(n.meta, 'status')) }))
      .sort((a, b) => (a.start !== b.start ? goCompare(a.start, b.start) : goCompare(a.path, b.path)));
    let current = '';
    let next = '';
    for (const c of cs) {
      if (c.status === 'active') {
        current = c.path;
        break;
      }
    }
    if (current === '') {
      for (const c of cs) {
        if (c.status !== 'closed' && c.start !== '' && c.end !== '' && c.start <= this.today && this.today <= c.end) {
          current = c.path;
          break;
        }
      }
    }
    let after = this.today;
    for (const c of cs) if (c.path === current) after = c.end;
    for (const c of cs) {
      if (c.path !== current && c.status !== 'closed' && c.start > after) {
        next = c.path;
        break;
      }
    }
    return { current, next };
  }
}

function keyNumber(key: string): number {
  const { n, ok } = splitKey(key);
  if (!ok || n.length > 12) return 0;
  return Number(n);
}

/** The name a reference points at: a link's target stem, else the value. */
function refName(v: string): string {
  v = trimSpace(v);
  let m = reRefWiki.exec(v);
  if (m) return stemOfTarget(m[1]);
  m = reRefMD.exec(v);
  if (m) {
    let d = trimSpace(m[2]);
    if (d.startsWith('<') && d.endsWith('>')) d = d.slice(1, -1);
    const i = d.search(/[#?]/);
    if (i >= 0) d = d.slice(0, i);
    if (d !== '') return stemOfTarget(unescapeMD(d));
    return trimSpace(m[1]);
  }
  return stemOfTarget(v);
}

function stemOfTarget(t: string): string {
  t = trimSpace(t);
  const i = t.lastIndexOf('/');
  if (i >= 0) t = t.slice(i + 1);
  return t.endsWith('.md') ? t.slice(0, -3) : t;
}

/** Loads a book from notes (rows `{text, meta}`), the way every read op does. */
export function loadBook(inp: Inp, ctx: PlanCtx): Book {
  return new Book(inp, ctx, issueRegistry(ctx));
}

/** One reference against a set of notes (refs.json). */
export function resolveRefInBook(kind: string, from: string, raw: string, notes: Record<string, { text: string; meta?: Meta | null }>, ctx: PlanCtx): Ref {
  return loadBook({ notes, paths: [] } as Inp, ctx).resolve(kind, from, raw);
}

// ---- rollups ---------------------------------------------------------------

export interface Rollup {
  leaves: number;
  done: number;
  est: number;
  done_est: number;
  percent: number;
}

const leafEst = (r: IssueRow): number => (r.est != null ? r.est : 1);

/** Progress over the descendant leaves; canceled leaves count in neither total. */
export function rollup(r: IssueRow, ch: Map<IssueRow, IssueRow[]>): Rollup | null {
  if (!(ch.get(r)?.length)) return null;
  const out: Rollup = { leaves: 0, done: 0, est: 0, done_est: 0, percent: 0 };
  const walk = (x: IssueRow): void => {
    const kids = ch.get(x);
    if (!kids?.length) {
      if (x.category === CatCanceled) return;
      out.leaves++;
      out.est += leafEst(x);
      if (x.category === CatDone) {
        out.done++;
        out.done_est += leafEst(x);
      }
      return;
    }
    for (const k of kids) walk(k);
  };
  walk(r);
  out.est = round2(out.est);
  out.done_est = round2(out.done_est);
  out.percent = percent(out.done_est, out.est);
  return out;
}

interface QueryCtx {
  today: string;
  me: string;
  current: string;
  next: string;
  b: Book;
}

function valueMatches(qc: QueryCtx, r: IssueRow, field: string, v: string): boolean {
  const b = qc.b;
  const fv = foldName(v);
  switch (field) {
    case 'type': {
      const t = b.reg.type(v);
      if (t) return t.id === r.typ || foldName(r.typ) === foldName(t.id) || foldName(r.typ) === foldName(t.name);
      return foldName(r.typ) === fv;
    }
    case 'status': {
      if (fv === 'all') return true;
      if (fv === 'open') return categoryOpen(r.category);
      if (fv === CatBacklog || fv === CatTodo || fv === CatActive || fv === CatDone || fv === CatCanceled) return r.category === fv;
      const s = b.reg.status(v);
      if (s) return r.statusKnown && foldName(r.status) !== '' && (r.status === s.id || foldName(r.status) === foldName(s.name) || foldName(r.status) === s.id);
      return foldName(r.status) === fv;
    }
    case 'project':
      if (fv === 'none') return r.projects.length === 0;
      return r.projects.some((p) => b.nameMatches('project', p, v));
    case 'assignee':
      if (fv === 'none') return r.assignee === '';
      if (fv === 'me') return qc.me !== '' && r.assignee === qc.me;
      return r.assignee === v || foldName(r.assignee) === fv;
    case 'cycle':
      if (!r.cycle || !r.cycle.path) return fv === 'none' && r.cycleRaw === '';
      if (fv === 'none') return false;
      if (fv === 'current') return qc.current !== '' && r.cycle.path === qc.current;
      if (fv === 'next') return qc.next !== '' && r.cycle.path === qc.next;
      return b.nameMatches('cycle', r.cycle.path, v);
    case 'release':
      if (!r.rel || !r.rel.path) return fv === 'none' && r.releaseRaw === '';
      if (fv === 'none') return false;
      return b.nameMatches('release', r.rel.path, v);
    case 'parent':
      if (fv === 'none') return r.treeParent == null;
      return r.treeParent != null && (r.treeParent.key === v || foldName(r.treeParent.key) === fv);
    case 'label':
      return r.labels.some((l) => foldName(l) === fv);
    case 'priority':
      return foldName(r.priority) === fv;
    case 'due':
      if (fv === 'none') return r.due === '';
      if (fv === 'overdue') return r.due !== '' && r.due < qc.today && categoryOpen(r.category);
      if (isoDate(v)) return r.due === v;
      if (fv.endsWith('d')) {
        const ds = fv.slice(0, -1);
        if (!/^[+-]?\d+$/.test(ds)) return false;
        const n = Number(ds);
        if (n < 0 || n > 3650) return false;
        return r.due !== '' && r.due >= qc.today && r.due <= addDaysISO(qc.today, n);
      }
      return false;
  }
  return false;
}

function queryCtx(b: Book, me: string): QueryCtx {
  const { current, next } = b.currentCycles();
  return { today: b.today, me, current, next, b };
}

/** The whole query: every term, the bare words, and the default
 *  `status:open` when the query names no status. */
function matches(qc: QueryCtx, r: IssueRow, q: Query): boolean {
  if (!hasField(q, 'status') && !categoryOpen(r.category)) return false;
  for (const t of q.terms) {
    const m = t.values.some((v) => valueMatches(qc, r, t.field, v));
    if (m === !!t.negate) return false;
  }
  const hay = foldName(r.key + ' ' + r.title);
  for (const w of q.text ?? []) if (!hay.includes(foldName(w))) return false;
  return true;
}

// ---- issue.list (§7) -------------------------------------------------------

/** The wire row of an issue (`rowView`). */
export function rowView(r: IssueRow): Meta {
  const v: Meta = { path: r.path, key: r.key, title: r.title, type: r.typ, status: r.status, category: r.category, rank: r.rank, projects: [...r.projects] };
  const set = (k: string, s: string) => {
    if (s !== '') v[k] = s;
  };
  set('priority', r.priority);
  set('assignee', r.assignee);
  set('start', r.start);
  set('due', r.due);
  if (r.parent?.path) v.parent = r.parent.path;
  if (r.cycle?.path) v.cycle = r.cycle.path;
  if (r.rel?.path) v.release = r.rel.path;
  if (r.est != null) v.est = r.est;
  if (r.labels.length > 0) v.labels = [...r.labels];
  if (categoryClosed(r.category)) {
    let ca = r.closedAt;
    if (ca === '') {
      const u = metaString(r.meta, 'updated_at');
      if (u.length >= 10 && isoDate(u.slice(0, 10))) ca = u.slice(0, 10);
    }
    set('closed_at', ca);
  }
  if (r.broken) v.broken = true;
  if (r.stale) v.stale = true;
  if (r.brokenParent) v.broken_parent = true;
  if (r.dupKey) v.duplicate_key = true;
  if (r.incomplete) v.incomplete = true;
  return v;
}

function findProjectNote(b: Book, arg: string): LumiNote {
  const p = arg.endsWith('.md') ? arg : arg + '.md';
  const n = b.noteOf('project', trimSpace(p));
  if (n) return n;
  const res = b.resolve('project', '', arg);
  if (res.state === RefOK || res.state === RefStale) return b.noteOf('project', res.path!)!;
  throw errf(res.state === RefAmbiguous ? 'ambiguous' : 'not_found', `project ${JSON.stringify(arg)} not found`);
}

function refuseV1Args(a: Meta, names: string[]): void {
  for (const n of names) {
    if (Object.prototype.hasOwnProperty.call(a, n)) {
      throw errf(ErrUnsupportedModel, `the argument "${n}" belongs to projects.model 1`, { arg: n });
    }
  }
}

export const planIssueList2: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['project', 'query', 'tree', 'limit', 'cursor', 'open', 'sprint', 'assignee', 'epic', 'milestone', 'label']);
  refuseV1Args(a, ['open', 'sprint', 'assignee', 'epic', 'milestone', 'label']);
  const b = loadBook(inp, ctx);
  const project = argStr(a, 'project');
  let scope = b.rows;
  if (project !== '' && foldName(project) !== 'all') {
    const n = findProjectNote(b, project);
    if (!n.overall) scope = b.rows.filter((r) => r.projects.includes(n.path));
  }
  const limit = argIntPtr(a, 'limit') ?? 200;
  if (limit < 1 || limit > 1000) throw errf(ErrInvalidArgs, 'limit is 1 to 1000');
  let off = 0;
  const cursor = argStr(a, 'cursor');
  if (cursor !== '') {
    if (!/^\d+$/.test(cursor)) throw errf(ErrInvalidArgs, 'invalid cursor');
    off = Number(cursor);
  }
  const tree = argBool(a, 'tree');
  const q = parseQuery(argStr(a, 'query'));
  const qc = queryCtx(b, b.ctx.me);
  const hit = scope.filter((r) => matches(qc, r, q));
  const inHit = new Set(hit);
  interface Line {
    r: IssueRow;
    depth: number;
    ghost: boolean;
  }
  const lines: Line[] = [];
  const ch = b.children();
  if (tree) {
    const show = new Set<IssueRow>();
    for (const r of hit) for (let cur: IssueRow | null = r; cur && !show.has(cur); cur = cur.treeParent) show.add(cur);
    const walk = (r: IssueRow, d: number): void => {
      lines.push({ r, depth: d, ghost: !inHit.has(r) });
      for (const c of ch.get(r) ?? []) if (show.has(c)) walk(c, d + 1);
    };
    for (const r of b.rows) if (show.has(r) && !r.treeParent) walk(r, 0);
  } else for (const r of hit) lines.push({ r, depth: 0, ghost: false });
  const total = lines.length;
  if (off > total) off = total;
  const end = Math.min(off + limit, total);
  const rows = lines.slice(off, end).map((l) => {
    const v = rowView(l.r);
    if (tree) {
      v.depth = l.depth;
      if (l.ghost) v.ghost = true;
      const ru = rollup(l.r, ch);
      if (ru) v.rollup = ru;
    }
    return v;
  });
  const res: Meta = { rows, total };
  if (end < total) res.next = String(end);
  return { steps: [], result: res };
};
