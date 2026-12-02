// Edit algebra of lumi-ops/1 (SPEC-OPS §4.1), the port of go/ops
// edits.go. Offsets are UTF-16 code units (JS strings, Yjs, the wire).
// DiffRange / DiffEdits are the web's own text-diff.ts, which the Go
// planner ports byte for byte.

import { diffEdits as webDiffEdits, diffRange as webDiffRange, type TextEdit } from '../text-diff.ts';

/** Replace text[from, to) with insert (UTF-16 code units). */
export type Edit = TextEdit;

function isHigh(c: number): boolean {
  return c >= 0xd800 && c <= 0xdbff;
}
function isLow(c: number): boolean {
  return c >= 0xdc00 && c <= 0xdfff;
}

/** i does not split a surrogate pair. */
export function boundary(s: string, i: number): boolean {
  return i === 0 || i === s.length || !(isLow(s.charCodeAt(i)) && isHigh(s.charCodeAt(i - 1)));
}

/** Sorts edits ascending, drops no-ops, fuses touching edits and checks
 *  they are disjoint and on character boundaries. Throws on bad edits. */
export function normalize(text: string, edits: readonly Edit[]): Edit[] {
  const es: Edit[] = [];
  for (const e of edits) {
    if (e.from === e.to && e.insert === '') continue;
    if (e.from < 0 || e.to > text.length || e.from > e.to) throw new Error(`edit [${e.from},${e.to}) out of range`);
    if (!boundary(text, e.from) || !boundary(text, e.to)) throw new Error(`edit [${e.from},${e.to}) splits a character`);
    es.push({ from: e.from, to: e.to, insert: e.insert });
  }
  // Stable sort (Array.prototype.sort is stable).
  es.sort((a, b) => a.from - b.from || a.to - b.to);
  const out: Edit[] = [];
  for (const e of es) {
    const last = out[out.length - 1];
    if (last) {
      if (e.from < last.to) throw new Error('overlapping edits');
      if (e.from === last.to) {
        last.to = e.to;
        last.insert += e.insert;
        continue;
      }
    }
    out.push(e);
  }
  return out;
}

/** Applies disjoint edits (original coordinates) to text. */
export function apply(text: string, edits: readonly Edit[]): string {
  const es = [...edits].sort((a, b) => b.from - a.from);
  let out = text;
  for (const e of es) out = out.slice(0, e.from) + e.insert + out.slice(e.to);
  return out;
}

/** Normalizes, then applies (throws on bad edits). */
export function applyChecked(text: string, edits: readonly Edit[]): string {
  return apply(text, normalize(text, edits));
}

/** The edits that turn apply(text, edits) back into text, in the new
 *  text's coordinates. `edits` must be normalized. */
export function inverse(text: string, edits: readonly Edit[]): Edit[] {
  const out: Edit[] = [];
  let delta = 0;
  for (const e of edits) {
    const from = e.from + delta;
    out.push({ from, to: from + e.insert.length, insert: text.slice(e.from, e.to) });
    delta += e.insert.length - (e.to - e.from);
  }
  return out;
}

/** The single smallest edit turning a into b, shifted by offset. */
export function diffRange(a: string, b: string, offset = 0): Edit | null {
  return webDiffRange(a, b, offset);
}

/** The multi-hunk minimal diff (CRDT protocol §13.1). */
export function diffEdits(a: string, b: string): Edit[] {
  return webDiffEdits(a, b, 400);
}

/** Total length change of edits. */
export function deltaOf(es: readonly Edit[]): number {
  let d = 0;
  for (const e of es) d += e.insert.length - (e.to - e.from);
  return d;
}

export function shift(edits: Edit[], by: number): Edit[] {
  for (const e of edits) {
    e.from += by;
    e.to += by;
  }
  return edits;
}

/** Sorts and fuses an insert that touches a deletion end (or two
 *  removals overlapping through a shared space). */
export function mergeTouching(edits: readonly Edit[]): Edit[] {
  if (edits.length < 2) return [...edits];
  const es = edits.map((e) => ({ ...e }));
  // insertion sort (stable), as Go does
  for (let i = 1; i < es.length; i++) {
    for (let j = i; j > 0 && (es[j].from < es[j - 1].from || (es[j].from === es[j - 1].from && es[j].to < es[j - 1].to)); j--) {
      [es[j], es[j - 1]] = [es[j - 1], es[j]];
    }
  }
  const out: Edit[] = [es[0]];
  for (const e of es.slice(1)) {
    const last = out[out.length - 1];
    if (e.from <= last.to) {
      last.insert = last.insert + e.insert;
      last.to = Math.max(last.to, e.to);
      continue;
    }
    out.push(e);
  }
  return out;
}

/** Trims every edit to its own common prefix/suffix and drops edits
 *  that change nothing. */
export function trimEdits(text: string, edits: readonly Edit[]): Edit[] {
  const out: Edit[] = [];
  for (const e of edits) {
    if (e.from === e.to) {
      if (e.insert !== '') out.push(e);
      continue;
    }
    const t = diffRange(text.slice(e.from, e.to), e.insert, e.from);
    if (t) out.push(t);
  }
  return out;
}

/** Length of s in UTF-16 units (JS length; kept for symmetry with Go). */
export function utf16Len(s: string): number {
  return s.length;
}
