// Stage history `trail` (docs/SPEC-QUADRO-VIVO.md §5), port of go/ops
// trail.go: a bounded, op-owned frontmatter map written with every status
// change lumi makes.
//
//   trail:
//     at: "2026-12-08T14:03:12-03:00"   # last recorded move; absent after a correction
//     path: todo doing review           # last ≤ 16 stops
//     returns: 1                        # recorded hops into an earlier step
//     visits: doing:2 review:1 todo:1   # every stop ever, by id, sorted

import { fields, goCompare, type IssueStatus } from './core.ts';
import { flowGraph, type FlowGraph } from './flow.ts';
import { formatRFC3339, parseInstant, parseRFC3339, type Instant } from './instant.ts';


/** The stops a trail keeps / the display shows / the correction window. */
export const TrailCap = 16;
export const TrailShow = 6;
export const TrailCorrectionMs = 30_000;

export interface TrailData {
  at: string;
  path: string[];
  returns: number;
  visits: Map<string, number>;
}

const reTrailID = /^[^\s:]+$/;

function trailInt(v: unknown): number | null {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 0 ? v : null;
  if (typeof v === 'string') {
    const t = v.trim();
    if (!/^[+-]?\d+$/.test(t)) return null;
    const n = Number(t);
    return n >= 0 ? n : null;
  }
  return null;
}

/** A stored trail; null when absent or unparsable. */
export function parseTrail(v: unknown): TrailData | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const m = v as Record<string, unknown>;
  const path = fields(typeof m.path === 'string' ? m.path : '');
  if (!path.length || path.some((id) => !reTrailID.test(id))) return null;
  const returns = trailInt(m.returns);
  if (returns == null) return null;
  const visits = new Map<string, number>();
  for (const f of fields(typeof m.visits === 'string' ? m.visits : '')) {
    const c = f.indexOf(':');
    if (c < 0) return null;
    const id = f.slice(0, c);
    const ks = f.slice(c + 1);
    if (id === '' || !reTrailID.test(id) || !/^[+-]?\d+$/.test(ks) || Number(ks) < 1) return null;
    visits.set(id, (visits.get(id) ?? 0) + Number(ks));
  }
  if (!visits.size) return null;
  let at = '';
  if (typeof m.at === 'string' && m.at !== '' && parseRFC3339(m.at) != null) at = m.at;
  return { at, path, returns, visits };
}

/** The stored form (path / visits space-separated, visits sorted by id). */
export function trailValue(t: TrailData): Record<string, unknown> {
  const ids = [...t.visits.keys()].sort(goCompare);
  const out: Record<string, unknown> = { path: t.path.join(' '), returns: t.returns, visits: ids.map((id) => id + ':' + t.visits.get(id)).join(' ') };
  if (t.at !== '') out.at = t.at;
  return out;
}

function hop(t: TrailData, g: FlowGraph, to: string): void {
  if (g.isReturn(t.path[t.path.length - 1], to)) t.returns++;
  t.path.push(to);
  t.visits.set(to, (t.visits.get(to) ?? 0) + 1);
  if (t.path.length > TrailCap) t.path = t.path.slice(t.path.length - TrailCap);
}

/** The trail after a move status → to at now (null: nothing written). */
export function trailRecord(list: readonly IssueStatus[], trail: unknown, status: string, to: string, nowArg: Instant | Date | string, tz = ''): Record<string, unknown> | null {
  if (status === to || to === '') return null;
  const now = toInstant(nowArg, tz);
  if (!now) return null;
  const g = flowGraph(list);
  let t = parseTrail(trail);
  if (!t || status === '') {
    const first = status === '' ? to : status;
    t = { at: '', path: [first], returns: 0, visits: new Map([[first, 1]]) };
    if (first === to) {
      t.at = formatRFC3339(now);
      return trailValue(t);
    }
  } else if (t.path[t.path.length - 1] !== status) {
    hop(t, g, status); // stale (a hand edit): the current status is an unrecorded hop
  } else {
    const n = t.path.length;
    if (n >= 2 && t.path[n - 2] === to && t.at !== '') {
      const at = parseRFC3339(t.at);
      if (at != null && now.ms - at < TrailCorrectionMs) {
        t.path = t.path.slice(0, n - 1);
        const v = (t.visits.get(status) ?? 0) - 1;
        if (v <= 0) t.visits.delete(status);
        else t.visits.set(status, v);
        if (g.isReturn(to, status) && t.returns > 0) t.returns--;
        t.at = '';
        return trailValue(t);
      }
    }
  }
  hop(t, g, to);
  t.at = formatRFC3339(now);
  return trailValue(t);
}

export interface TrailVisit {
  id: string;
  n: number;
}

/** The panel's "caminho" (§5.2). */
export interface TrailView {
  shown: string[];
  before: number;
  return_hops: boolean[];
  /** Only when before > 0 (null otherwise). */
  visits: TrailVisit[] | null;
  returns: number;
}

/** The last 6 stops, the return hops between them, "… N antes" and (only
 *  then) the visits in registry order; null for an absent trail. */
export function trailDisplay(list: readonly IssueStatus[], trail: unknown): TrailView | null {
  const t = parseTrail(trail);
  if (!t) return null;
  const g = flowGraph(list);
  const shown = t.path.length > TrailShow ? t.path.slice(t.path.length - TrailShow) : [...t.path];
  let total = 0;
  for (const n of t.visits.values()) total += n;
  const v: TrailView = { shown, before: total > shown.length ? total - shown.length : 0, return_hops: [], visits: null, returns: t.returns };
  for (let i = 1; i < shown.length; i++) v.return_hops.push(g.isReturn(shown[i - 1], shown[i]));
  if (v.before > 0) {
    const visits: TrailVisit[] = [];
    const done = new Set<string>();
    for (const s of list) {
      const n = t.visits.get(s.id);
      if (n !== undefined && !done.has(s.id)) {
        visits.push({ id: s.id, n });
        done.add(s.id);
      }
    }
    for (const id of [...t.visits.keys()].filter((id) => !done.has(id)).sort(goCompare)) visits.push({ id, n: t.visits.get(id)! });
    v.visits = visits;
  }
  return v;
}

/** The recorded returns of a trail (the card's ↺ badge); 0 when none. */
export function trailReturns(trail: unknown): number {
  return parseTrail(trail)?.returns ?? 0;
}

/** now as an instant in the book zone (a Date, an RFC 3339 / wall-clock
 *  string read in tz, or an Instant). */
function toInstant(v: Instant | Date | string, tz: string): Instant | null {
  if (typeof v === 'string') return parseInstant(v, tz);
  if (v instanceof Date) return parseInstant(v.toISOString(), tz);
  return v;
}
