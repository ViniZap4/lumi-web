// The two quiet lines of a note (docs/SPEC-QUADRO-VIVO.md §10.5, §11.1;
// SPEC-PROPRIEDADES §7): the properties line under the title and the
// conversation line at the bottom of the note column. A port of lumi-spec
// `go/notaline`, held to `vectors/notaline` (notaline.vectors.test.ts).
// Pure and locale-free: the views format and measure the text themselves.

export interface Prop {
  key: string;
  type: string;
  value: unknown;
}
export interface Tasks {
  total: number;
  done: number;
  late: number;
}
export interface LineInput {
  /** YYYY-MM-DD, book timezone. */
  today: string;
  /** The issue's status is in a done stage. */
  closed: boolean;
  /** Visible properties in file order (hidden keys already removed). */
  props: readonly Prop[];
  tasks: Tasks;
}

/** Drop ranks: progress leaves first, then the assignee or tags, then a
 *  plain date, then the urgent priority; null never leaves. */
export type Item =
  | { kind: 'status'; key: 'status'; value: unknown; drop: null; prop: true }
  | { kind: 'priority'; key: 'priority'; value: string; tone: 'danger' | 'warning'; drop: number; prop: true }
  | { kind: 'assignee' | 'tags'; key: string; value: string[]; drop: number; prop: true }
  | { kind: 'date'; key: string; value: string; overdue: boolean; drop: number | null; prop: true }
  | { kind: 'progress'; done: number; total: number; drop: number; prop: false }
  | { kind: 'late'; n: number; drop: null; prop: false };

export interface Line {
  items: Item[];
  more: number;
}

/** `null`, blank strings and empty lists are not values (`false`, `0` are). */
export function isEmpty(v: unknown): boolean {
  return v == null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);
}

function list(v: unknown): string[] {
  const xs = typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  return xs.map((s) => s.trim().replace(/^@/, '')).filter(Boolean);
}

/** The date part of a date or datetime value ('' when it is not one). */
function day(v: unknown): string {
  if (typeof v !== 'string' || v.length < 10) return '';
  return v[4] === '-' && v[7] === '-' ? v.slice(0, 10) : '';
}

export function compose(inp: LineInput): Line {
  const get = new Map<string, Prop>();
  for (const p of inp.props) if (!isEmpty(p.value)) get.set(p.key, p);
  const issue = get.has('status');
  const shown = new Set<string>();
  const items: Item[] = [];
  const status = get.get('status');
  if (status) {
    items.push({ kind: 'status', key: 'status', value: status.value, drop: null, prop: true });
    shown.add('status');
  }
  if (issue) {
    shown.add('type'); // the kind icon before the key, never an item
    const pr = get.get('priority')?.value;
    if (pr === 'p0' || pr === 'p1') {
      items.push({ kind: 'priority', key: 'priority', value: pr, tone: pr === 'p0' ? 'danger' : 'warning', drop: 4, prop: true });
      shown.add('priority');
    }
    const us = list(get.get('assignee')?.value);
    if (us.length) {
      items.push({ kind: 'assignee', key: 'assignee', value: us, drop: 2, prop: true });
      shown.add('assignee');
    }
    for (const k of ['due', 'target', 'start']) {
      const d = day(get.get(k)?.value);
      if (!d) continue;
      const overdue = k === 'due' && !inp.closed && d < inp.today;
      items.push({ kind: 'date', key: k, value: d, overdue, drop: overdue ? null : 3, prop: true });
      shown.add(k);
      break;
    }
  } else {
    const ts = list(get.get('tags')?.value).map((t) => t.replace(/^#/, ''));
    if (ts.length) {
      items.push({ kind: 'tags', key: 'tags', value: ts, drop: 2, prop: true });
      shown.add('tags');
    }
  }
  if (inp.tasks.total > 0) items.push({ kind: 'progress', done: inp.tasks.done, total: inp.tasks.total, drop: 1, prop: false });
  if (inp.tasks.late > 0 && !inp.closed) items.push({ kind: 'late', n: inp.tasks.late, drop: null, prop: false });
  const counted = new Set<string>();
  for (const p of inp.props) if (!shown.has(p.key) && p.key !== 'title' && !isEmpty(p.value)) counted.add(p.key);
  return { items, more: counted.size };
}

export interface FitItem {
  w: number;
  drop: number | null;
  prop: boolean;
}

/** The width of `+N` in cells (the web measures its own). */
export const moreWidth = (n: number): number => 1 + String(n).length;

/** Drops items until the line fits `budget`: lowest rank first, the
 *  rightmost of a rank first; a dropped property joins `+N`, measured by
 *  `mw`. `clipped`: nothing more can leave and it still does not fit. */
export function fit(items: readonly FitItem[], sep: number, budget: number, more: number, mw: (n: number) => number = moreWidth): { kept: number[]; more: number; clipped: boolean } {
  const alive = items.map(() => true);
  const width = (): number => {
    let w = 0;
    let n = 0;
    items.forEach((it, i) => {
      if (alive[i]) (w += it.w), n++;
    });
    if (more > 0) (w += mw(more)), n++;
    return w + (n > 1 ? sep * (n - 1) : 0);
  };
  let clipped = false;
  while (width() > budget) {
    let best = -1;
    items.forEach((it, i) => {
      if (alive[i] && it.drop != null && (best < 0 || it.drop <= items[best].drop!)) best = i;
    });
    if (best < 0) {
      clipped = true;
      break;
    }
    alive[best] = false;
    if (items[best].prop) more++;
  }
  return { kept: items.flatMap((_, i) => (alive[i] ? [i] : [])), more, clipped };
}

export interface ConvComment {
  id: string;
  author: string;
  agent?: boolean;
  /** YYYY-MM-DD HH:MM, floating. */
  at: string;
}
export interface ConvThread {
  root: string;
  resolved: boolean;
  comments: readonly ConvComment[];
}
export interface ConvInput {
  me: string;
  /** This device's read marker for the note; null = never opened here. */
  last_seen: string | null;
  draft: boolean;
  pending: number;
  can_comment: boolean;
  threads: readonly ConvThread[];
}
export interface Conv {
  show: boolean;
  open: number;
  resolved: number;
  last: { id: string; author: string; agent: boolean; at: string } | null;
  unread: boolean;
  draft: boolean;
  pending: number;
  hint: boolean;
}

/** The conversation line. Only open threads make news; your own comments
 *  never do (an agent's do, even under your name); a note never opened on
 *  this device has no dot. Times compare as strings (minute resolution). */
export function summarise(inp: ConvInput): Conv {
  let open = 0;
  let resolved = 0;
  const news: ConvComment[] = [];
  for (const t of inp.threads) {
    if (t.resolved) resolved++;
    else {
      open++;
      news.push(...t.comments);
    }
  }
  // Stable: equal times keep file order, so the later one in the file wins.
  const last = news.reduce<ConvComment | null>((a, c) => (!a || c.at >= a.at ? c : a), null);
  const seen = inp.last_seen;
  const unread = seen != null && news.some((c) => !(c.author === inp.me && !c.agent) && c.at > seen);
  const show = inp.threads.length > 0 || inp.draft || inp.pending > 0;
  return {
    show,
    open,
    resolved,
    last: last && { id: last.id, author: last.author, agent: !!last.agent, at: last.at },
    unread,
    draft: inp.draft,
    pending: inp.pending,
    hint: !show && inp.can_comment,
  };
}
