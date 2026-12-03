// Local edits never cut a surrogate pair on their way to Yjs (CRDT
// protocol §15.3).
//
// CodeMirror's DOM-change diff (`findDiff` in @codemirror/view) compares
// UTF-16 units, so replacing 😀 with 😁 through the emoji picker, an IME
// or autocorrect keeps the shared high half and arrives as "replace the
// low half". y-codemirror.next forwards that verbatim and lib0 encodes the
// lone half as U+FFFD: every peer receives an edit that splits a pair it
// holds whole (Yjs repairs it; yrs had to be patched; the Mac quarantines
// what it cannot repair). vim's code-unit motions (`r`, `x`) can do the
// same.
//
// The filter below appends a sequential no-op change that rewrites the
// retained neighbours of every such edge with themselves. The composed
// transaction then replaces whole pairs (and whole grapheme clusters the
// edit cut into: ZWJ emoji, flags, combining marks), so ySync emits
// `delete(pair) + insert(new pair)`. The resulting text is unchanged,
// except that a lone surrogate left in the edited span becomes U+FFFD:
// that is what peers receive anyway, and it keeps this replica equal to
// theirs.
//
// Remote applies (ySync's own transactions, which also carry undo and
// redo) are never widened. When a peer's edit cuts a pair this editor
// holds, Yjs turns both halves into U+FFFD in the Y.Text without telling
// the editor (yjs#248); the filter scrubs the halves next to the remote
// change the same way, inside ySync's transaction, so the editor stays
// equal to the Y.Text and nothing is sent back.

import {
  EditorState,
  findClusterBreak,
  type Annotation,
  type ChangeSet,
  type ChangeSpec,
  type Extension,
  type Text,
  type Transaction,
  type TransactionSpec,
} from '@codemirror/state';
import { ySyncFacet } from 'y-codemirror.next';

const REPLACEMENT = '\uFFFD';
/** Grapheme widening only looks this far around an edge (long lines). */
const CLUSTER_WINDOW = 128;

const isHigh = (c: number): boolean => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number): boolean => c >= 0xdc00 && c <= 0xdfff;

function unitAt(doc: Text, pos: number): number {
  return pos < 0 || pos >= doc.length ? -1 : doc.sliceString(pos, pos + 1).charCodeAt(0);
}

/** A surrogate pair straddles `pos` (high half before it, low at it). */
export function cutsPair(doc: Text, pos: number): boolean {
  return isHigh(unitAt(doc, pos - 1)) && isLow(unitAt(doc, pos));
}

/** Plain text (Latin and below, no joiners or marks) always breaks here. */
function trivialBreak(doc: Text, pos: number): boolean {
  const a = unitAt(doc, pos - 1);
  const b = unitAt(doc, pos);
  return a < 0x300 && b < 0x300;
}

/**
 * The grapheme cluster of `doc` that contains `pos` strictly inside it, as
 * [start, end), or null when `pos` is a cluster boundary. Clusters never
 * cross a line break; very long lines are examined in a window only.
 */
export function clusterAround(doc: Text, pos: number): [number, number] | null {
  if (pos <= 0 || pos >= doc.length || trivialBreak(doc, pos)) return null;
  const line = doc.lineAt(pos);
  if (pos === line.from || pos === line.to) return null;
  let from = Math.max(line.from, pos - CLUSTER_WINDOW);
  if (from > line.from && cutsPair(doc, from)) from--;
  const to = Math.min(line.to, pos + CLUSTER_WINDOW);
  const text = doc.sliceString(from, to);
  const rel = pos - from;
  let prev = 0;
  let b = 0;
  while (b < rel) {
    prev = b;
    const next = findClusterBreak(text, b, true);
    if (next <= b) return null;
    b = next;
  }
  return b === rel ? null : [from + prev, from + b];
}

/** Lone surrogates in `s` replaced by U+FFFD (pairs kept). */
export function scrubLoneSurrogates(s: string): string {
  if (!/[\uD800-\uDFFF]/.test(s)) return s;
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (isHigh(c) && isLow(s.charCodeAt(i + 1))) {
      out += s[i] + s[i + 1];
      i++;
    } else if (isHigh(c) || isLow(c)) {
      out += REPLACEMENT;
    } else {
      out += s[i];
    }
  }
  return out;
}

/**
 * The sequential fix-up for a transaction from `start` to `next` through
 * `changes`: changes over `next`, each rewriting a span with its own text
 * (lone halves scrubbed), or [] when every edge already sits on a pair and
 * cluster boundary and nothing needs scrubbing.
 */
export function pairSafeFixup(start: Text, next: Text, changes: ChangeSet): ChangeSpec[] {
  const ranges: [number, number, number, number][] = [];
  changes.iterChangedRanges((fromA, toA, fromB, toB) => ranges.push([fromA, toA, fromB, toB]));
  // [from, to) over `next`, and whether it reaches past the edit itself.
  const spans: [number, number, boolean][] = [];
  ranges.forEach(([fromA, toA, fromB, toB], i) => {
    // Widening never crosses into a neighbouring edit: spans that meet merge.
    const floor = i > 0 ? ranges[i - 1][1] : 0;
    const ceil = i + 1 < ranges.length ? ranges[i + 1][0] : start.length;
    let a = fromA;
    if (cutsPair(start, a) || cutsPair(next, fromB)) a--;
    const ca = clusterAround(start, a);
    if (ca) a = ca[0];
    a = Math.max(a, floor);
    let z = toA;
    if (cutsPair(start, z) || cutsPair(next, toB)) z++;
    const cz = clusterAround(start, z);
    if (cz) z = cz[1];
    z = Math.min(z, ceil);
    const sB = fromB - (fromA - a);
    const eB = toB + (z - toA);
    const wide = sB < fromB || eB > toB;
    const last = spans[spans.length - 1];
    if (last && sB <= last[1]) {
      last[1] = Math.max(last[1], eB);
      last[2] = true;
    } else {
      spans.push([sB, eB, wide]);
    }
  });
  const out: ChangeSpec[] = [];
  for (const [from, to, wide] of spans) {
    const text = next.sliceString(from, to);
    const clean = scrubLoneSurrogates(text);
    if (wide || clean !== text) out.push({ from, to, insert: clean });
  }
  return out;
}

/**
 * The extension: put it in every editable editor bound to a Y.Text
 * (NoteEditor, next to ySync). Transactions ySync dispatches for remote
 * updates (and for undo/redo, which reach the editor the same way) are
 * left alone.
 */
export function pairSafeEdits(): Extension {
  return EditorState.transactionFilter.of((tr): TransactionSpec | readonly TransactionSpec[] => {
    if (!tr.docChanged) return tr;
    if (fromYSync(tr)) {
      const scrub = remoteScrub(tr.newDoc, tr.changes);
      return scrub.length === 0 ? tr : [tr, { changes: scrub, sequential: true }];
    }
    const fix = pairSafeFixup(tr.startState.doc, tr.newDoc, tr.changes);
    if (fix.length === 0) return tr;
    // The fix-up keeps every length, so the selection the edit produced
    // stays valid as is.
    return [tr, { changes: fix, selection: tr.newSelection, sequential: true }];
  });
}

/**
 * For a remote change: lone halves right at its edges (a pair the change
 * cut) become U+FFFD, as Yjs already made them in the Y.Text.
 */
export function remoteScrub(next: Text, changes: ChangeSet): ChangeSpec[] {
  const spans: [number, number][] = [];
  changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    const from = Math.max(0, fromB - 1);
    const to = Math.min(next.length, toB + 1);
    const last = spans[spans.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else spans.push([from, to]);
  });
  const out: ChangeSpec[] = [];
  for (const [from, to] of spans) {
    const text = next.sliceString(from, to);
    const clean = scrubLoneSurrogates(text);
    if (clean !== text) out.push({ from, to, insert: clean });
  }
  return out;
}

/**
 * ySync tags the transactions it dispatches with an annotation whose value
 * is its YSyncConfig. y-codemirror.next does not export that annotation
 * type, so match on the value (pinned by pair-safe-edits.test.ts).
 */
function fromYSync(tr: Transaction): boolean {
  const conf = tr.startState.facet(ySyncFacet);
  if (!conf) return false;
  const anns = (tr as unknown as { annotations?: readonly Annotation<unknown>[] }).annotations;
  return Array.isArray(anns) && anns.some((a) => a.value === conf);
}
