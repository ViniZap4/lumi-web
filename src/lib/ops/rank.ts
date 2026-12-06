// Issue order (SPEC-PROJECTS-V2 §5, port of go/ops/rank.go): one
// fractional-index `rank` string per issue for the whole book, over the
// base-62 digits 0-9 A-Z a-z in ASCII order, never ending in `0`. Pure and
// byte-exact; vectors/projects2/rank.json pins it.

import { fnv1a32, goCompare } from './core.ts';

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = 62;
export const RANK_MAX_LEN = 64;
/** A rank longer than this flags the book `rerank_suggested`. */
export const RANK_SUGGEST_LEN = 24;
/** A rank longer than this makes issue.rerank respace its run. */
export const RANK_WINDOW_LEN = 12;

const reRank = /^[0-9A-Za-z]{1,64}$/;

export function validRank(s: string | undefined | null): s is string {
  return !!s && reRank.test(s) && s[s.length - 1] !== '0';
}

const idx = (c: string): number => DIGITS.indexOf(c);

/** The rank strictly between a and b (empty = open end); null when no rank
 *  fits ("rank full": run issue.rerank). `key` jitters the pick. */
export function rankBetween(a: string, b: string, key: string): string | null {
  if ((a !== '' && !validRank(a)) || (b !== '' && !validRank(b))) return null;
  if (a !== '' && b !== '' && a >= b) return null;
  const jit = fnv1a32(key) & 0x7fffffff;
  let out = '';
  let bound = b !== '';
  for (let i = 0; i <= RANK_MAX_LEN; i++) {
    let da = -1;
    let db = BASE;
    if (i < a.length) da = idx(a[i]);
    if (bound) {
      if (i < b.length) db = idx(b[i]);
      else return null;
    }
    let lo = da + 1;
    if (lo < 1) lo = 1;
    const hi = db - 1;
    if (lo <= hi) {
      const w = hi - lo + 1;
      const q = Math.floor(w / 4);
      const width = w - 2 * q;
      return out + DIGITS[lo + q + (jit % width)];
    }
    const x = da < 0 ? 0 : da;
    out += DIGITS[x];
    if (x < db) bound = false;
  }
  return null;
}

// ---- keys and order ----------------------------------------------------------

const reKeyTail = /^(.*)-([0-9]+)$/;

export function splitKey(key: string): { prefix: string; n: string; ok: boolean } {
  const m = reKeyTail.exec(key);
  if (!m) return { prefix: key, n: '0', ok: false };
  const n = m[2].replace(/^0+/, '');
  return { prefix: m[1], n: n === '' ? '0' : n, ok: true };
}

/** Prefix bytewise, then n numerically (LUMI-41 < LUMI-100), then the key. */
export function compareKeys(a: string, b: string): number {
  const pa = splitKey(a);
  const pb = splitKey(b);
  const c = goCompare(pa.prefix, pb.prefix);
  if (c !== 0) return Math.sign(c);
  if (pa.n.length !== pb.n.length) return pa.n.length < pb.n.length ? -1 : 1;
  if (pa.n !== pb.n) return pa.n < pb.n ? -1 : 1;
  return Math.sign(goCompare(a, b));
}

export interface RankRow {
  path: string;
  key?: string;
  rank?: string;
}

/** The global order: ranked rows by rank, then key, then path; an issue
 *  with no valid rank sorts after every ranked one. */
export function rankLess(a: RankRow, b: RankRow): boolean {
  const ra = validRank(a.rank) ? a.rank : '';
  const rb = validRank(b.rank) ? b.rank : '';
  if ((ra === '') !== (rb === '')) return ra !== '';
  if (ra !== rb) return ra < rb;
  const c = compareKeys(a.key ?? '', b.key ?? '');
  if (c !== 0) return c < 0;
  return goCompare(a.path, b.path) < 0;
}

export function rankCompare(a: RankRow, b: RankRow): number {
  return rankLess(a, b) ? -1 : rankLess(b, a) ? 1 : 0;
}

/** Sorts rows in the global order (stable). */
export function sortRankRows<T extends RankRow>(rows: T[]): T[] {
  return rows.sort(rankCompare);
}

// ---- respacing ---------------------------------------------------------------

function rankNum(s: string, length: number): bigint {
  let n = 0n;
  for (let i = 0; i < length; i++) n = n * 62n + BigInt(i < s.length ? idx(s[i]) : 0);
  return n;
}

function numRank(n: bigint, length: number): string {
  const b: string[] = new Array(length);
  let x = n;
  for (let i = length - 1; i >= 0; i--) {
    b[i] = DIGITS[Number(x % 62n)];
    x /= 62n;
  }
  return b.join('');
}

/** Valid numbers (not ≡ 0 mod 62) in [0, x]. */
function validBelow(x: bigint): bigint {
  if (x < 0n) return 0n;
  return x - x / 62n;
}

/** count increasing, evenly spread ranks of the shortest length strictly
 *  between lo and hi (empty = open); null when they do not fit. */
export function rankRespace(count: number, lo: string, hi: string): string[] | null {
  if (count <= 0) return [];
  if ((lo !== '' && !validRank(lo)) || (hi !== '' && !validRank(hi)) || (lo !== '' && hi !== '' && lo >= hi)) return null;
  for (let L = 1; L <= RANK_MAX_LEN; L++) {
    let a: bigint;
    if (lo === '') a = 0n;
    else a = validBelow(rankNum(lo.length > L ? lo.slice(0, L) : lo, L));
    let u: bigint;
    if (hi === '') u = 62n ** BigInt(L);
    else if (hi.length <= L) u = rankNum(hi, L);
    else u = rankNum(hi.slice(0, L), L) + 1n;
    const bnd = validBelow(u - 1n);
    const m = bnd - a;
    if (m < BigInt(count)) continue;
    const out: string[] = [];
    for (let k = 1; k <= count; k++) {
      let t = (BigInt(2 * k - 1) * m) / BigInt(2 * count) + a;
      t = t + t / 61n + 1n;
      out.push(numRank(t, L));
    }
    return out;
  }
  return null;
}

export interface RerankWindow {
  paths: string[];
  ranks: string[];
}

/** The runs of rows (already in the global order) holding a rank longer
 *  than RANK_WINDOW_LEN, cut to at most `limit` rows, each respaced
 *  between the ranks just outside it. */
export function rerankPlan(rows: RankRow[], start: number, limit: number): RerankWindow[] {
  const out: RerankWindow[] = [];
  let used = 0;
  let i = start;
  const long = (r: RankRow) => validRank(r.rank) && r.rank.length > RANK_WINDOW_LEN;
  while (i < rows.length && used < limit) {
    if (!long(rows[i])) {
      i++;
      continue;
    }
    let j = i;
    while (j < rows.length && long(rows[j]) && used + (j - i) < limit) j++;
    const lo = i > 0 && validRank(rows[i - 1].rank) ? rows[i - 1].rank! : '';
    const hi = j < rows.length && validRank(rows[j].rank) ? rows[j].rank! : '';
    const ranks = rankRespace(j - i, lo, hi);
    if (ranks) out.push({ paths: rows.slice(i, j).map((r) => r.path), ranks });
    used += j - i;
    i = j;
  }
  return out;
}
