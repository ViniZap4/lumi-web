// A canvas edit in the file's own layout (B-100).
//
// The planners re-serialise the file and diff: in lumi's own layout that is
// a small edit, in any other (a file on one line, as generators write it)
// the first edit replaced the whole text. Undoing that after somebody else's
// edit brought the old text back around their characters: invalid JSON for
// everybody. So an op on such a file is planned on the same JSON in lumi's
// layout, and its edits are moved here to the file as it is, token by token.
// The file keeps its layout and nothing but the change is written.

import { applyTextEdits, assertDisjoint, type TextEdit } from '../text-diff.ts';
import { layoutCanvas, parseCanvas } from './canvas.ts';
import { healMissingCommas } from './canvas-recover.ts';

interface Token {
  from: number;
  to: number;
}

/** The tokens of a text that is valid JSON. */
function tokens(s: string): Token[] {
  const out: Token[] = [];
  const re = /"[^"\\]*(?:\\.[^"\\]*)*"|[{}[\]:,]|[^\s{}[\]:,"]+/g;
  for (let m = re.exec(s); m; m = re.exec(s)) out.push({ from: m.index, to: re.lastIndex });
  return out;
}

/** The same JSON, token for token? (A value may be spelled otherwise: 1.0
 *  and 1, \u00e9 and é.) `same[i]`: also spelled alike. */
function pair(a: string, ta: Token[], b: string, tb: Token[]): boolean[] | null {
  if (ta.length !== tb.length) return null;
  const same: boolean[] = [];
  for (let i = 0; i < ta.length; i++) {
    const x = a.slice(ta[i].from, ta[i].to);
    const y = b.slice(tb[i].from, tb[i].to);
    same.push(x === y);
    if (x === y) continue;
    try {
      if (JSON.parse(x) !== JSON.parse(y)) return null;
    } catch {
      return null;
    }
  }
  return same;
}

function isJSON(s: string): boolean {
  try {
    JSON.parse(s);
    return true;
  } catch {
    return false;
  }
}

/** Two lists as one: `then` is in the coordinates of what `first` (inserts
 *  only) leaves; the result is in those before it. */
function together(first: readonly TextEdit[], then: readonly TextEdit[]): TextEdit[] {
  let k = 0;
  const all = first.map((e) => ({ ...e, at: e.from + e.insert.length * k++ }));
  const back = (p: number): number => p - all.filter((c) => c.at < p).length;
  const parts = [
    // One inside a replaced range goes with it.
    ...all.filter((c) => !then.some((e) => e.from <= c.at && c.at < e.to)),
    ...then.map((e) => ({ from: back(e.from), to: back(e.to), insert: e.insert, at: e.from })),
  ].sort((a, b) => a.at - b.at || a.to - a.from - (b.to - b.from));
  const out: TextEdit[] = [];
  for (const { from, to, insert } of parts) {
    const last = out[out.length - 1];
    if (last && from <= last.to) {
      last.insert += insert;
      last.to = Math.max(last.to, to);
    } else out.push({ from, to, insert });
  }
  return out;
}

/** First token that ends after `at` (its index, or the count). */
function tokenAfter(ts: Token[], at: number): number {
  let lo = 0;
  let hi = ts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ts[mid].to > at) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

const inside = (ts: Token[], at: number): boolean => {
  const i = tokenAfter(ts, at);
  return i < ts.length && ts[i].from < at;
};

/** The commas two cards added at once lack between them (canvas-recover.ts),
 *  as edits; null when that is not all that is wrong. */
function missingCommas(text: string): TextEdit[] | null {
  try {
    JSON.parse(text);
    return [];
  } catch {
    const healed = healMissingCommas(text);
    if (healed === null) return null;
    const out: TextEdit[] = [];
    for (let i = 0, j = 0; j < healed.length; i++, j++) {
      if (text[i] === healed[j]) continue;
      if (healed[j] !== ',') return null;
      out.push({ from: i--, to: i + 1, insert: ',' });
    }
    return out;
  }
}

export class KeptLayout {
  private constructor(
    /** The file as it is. */
    private text: string,
    /** The same JSON in lumi's layout: what the ops are planned on. */
    public plain: string,
    /** To be written before anything `move` gives (missing commas). */
    readonly first: TextEdit[],
  ) {}

  /** Null when the file is in lumi's layout already, or cannot be kept
   *  (empty, not valid JSON, a key twice): the edit is planned as it is.
   *  Never throws. */
  static of(text: string): KeptLayout | null {
    try {
      return KeptLayout.read(text);
    } catch {
      return null;
    }
  }

  private static read(text: string): KeptLayout | null {
    if (!text.trim()) return null;
    const p = parseCanvas(text);
    if (!p.ok) return null;
    const plain = layoutCanvas(p.data.top, p.style);
    if (plain === text) return null;
    const first = missingCommas(text);
    if (!first) return null;
    const whole = applyTextEdits(text, first);
    if (!pair(whole, tokens(whole), plain, tokens(plain))) return null;
    return new KeptLayout(whole, plain, first);
  }

  /** Edits of `plain`, as edits of the file; both move on to the result.
   *  Null (and nothing moved) when they cannot be placed exactly. */
  move(edits: readonly TextEdit[]): TextEdit[] | null {
    try {
      return this.place(edits);
    } catch {
      return null;
    }
  }

  private place(edits: readonly TextEdit[]): TextEdit[] | null {
    const { text, plain } = this;
    const next = applyTextEdits(plain, edits);
    const T = tokens(text);
    const P = tokens(plain);
    const N = tokens(next);
    const same = pair(text, T, plain, P);
    if (!same) return null;
    const oneLine = !text.includes('\n');
    const out: TextEdit[] = [];
    let shift = 0;
    for (const e of [...edits].sort((a, b) => a.from - b.from || a.to - b.to)) {
      let { insert } = e;
      const at = e.from + shift;
      const end = at + insert.length;
      shift += insert.length - (e.to - e.from);
      const i = tokenAfter(P, e.from);
      const j = tokenAfter(P, e.to);
      let from: number;
      let to: number;
      // Where it starts: in a token, at the end of the one before (which it
      // makes longer), or between two.
      const grows = i > 0 && P[i - 1].to === e.from && inside(N, at);
      const k = i < P.length && P[i].from < e.from ? i : grows ? i - 1 : -1;
      if (k >= 0) {
        if (same[k]) from = T[k].from + (e.from - P[k].from);
        else {
          insert = plain.slice(P[k].from, e.from) + insert;
          from = T[k].from;
        }
      } else if (i > 0 && P[i - 1].to === e.from && !(e.to > e.from && i < P.length && P[i].from === e.from)) from = T[i - 1].to;
      else from = i < T.length ? T[i].from : text.length;
      // Where it ends: the same, with the token after.
      const cut = j < P.length && P[j].from < e.to;
      const joins = j < P.length && P[j].from === e.to && inside(N, end);
      if (cut || joins) {
        if (same[j]) to = T[j].from + (e.to - P[j].from);
        else {
          insert += plain.slice(e.to, P[j].to);
          to = T[j].to;
        }
        if (e.from === e.to && joins && k < 0) from = same[j] ? to : T[j].from;
      } else if (e.from === e.to) to = k >= 0 && !same[k] ? T[k].to : from;
      else if (j > 0 && P[j - 1].to === e.to) to = T[j - 1].to;
      else to = j < T.length ? T[j].from : text.length;
      // No line breaks in a file that has none (none is inside a string).
      if (oneLine) insert = insert.replace(/[\n\t]+/g, '');
      if (to > from || insert) out.push({ from, to: Math.max(from, to), insert });
    }
    assertDisjoint(out); // overlapping: throws, and is not placed
    const moved = applyTextEdits(text, out);
    if (!isJSON(moved) || !pair(moved, tokens(moved), next, N)) return null;
    this.text = moved;
    this.plain = next;
    return out;
  }
}

/** The edits of one planned op, in the file's own layout. */
export function planKeepingLayout<R extends { ok: true; out: { edits: TextEdit[] } } | { ok: false }>(text: string, plan: (text: string) => R): R {
  const kept = KeptLayout.of(text);
  if (!kept) return plan(text);
  const r = plan(kept.plain);
  if (!r.ok || !r.out.edits.length) return r;
  const whole = applyTextEdits(text, kept.first);
  const moved = kept.move(r.out.edits);
  const edits = moved && together(kept.first, moved);
  // Exactly the two after each other, or as it was planned before.
  return edits && applyTextEdits(text, edits) === applyTextEdits(whole, moved) ? { ...r, out: { ...r.out, edits } } : plan(text);
}
