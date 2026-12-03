// Remote caret shape from a peer's awareness state (CRDT client
// protocol §4.4, shared vectors spec/vectors/crdt/presence.cases.json).
// Pure: no DOM, no CodeMirror; the Mac port is LumiKit `PeerCaretShape`.
//
// A peer publishes `mode` beside `user` and `cursor`:
//   "normal" | "visual"  → block over the character under their cursor
//   "replace"            → underline under that character
//   "insert" | "none"    → thin line at `head`
// Missing or unknown values are "none" (older clients draw a line).

export type PeerMode = 'normal' | 'insert' | 'visual' | 'replace' | 'none';
export type CaretShape = 'block' | 'bar' | 'underline';

const MODES: ReadonlySet<string> = new Set(['normal', 'insert', 'visual', 'replace', 'none']);

/** The awareness `mode` field, defaulting to "none". */
export function peerMode(v: unknown): PeerMode {
  return typeof v === 'string' && MODES.has(v) ? (v as PeerMode) : 'none';
}

export function caretShape(mode: PeerMode): CaretShape {
  if (mode === 'normal' || mode === 'visual') return 'block';
  if (mode === 'replace') return 'underline';
  return 'bar';
}

export interface CaretCell {
  shape: CaretShape;
  /** Where the caret is drawn (UTF-16 offset). A block / underline
   *  covers the character starting here. */
  at: number;
  /** No character to cover (line end or document end): the cell is
   *  one space wide. Always false for a bar. */
  eol: boolean;
}

/**
 * Where a peer's caret goes. `anchor`/`head` are their resolved
 * selection (editor positions between characters, as y-codemirror
 * publishes it). A forward visual selection is inclusive of the
 * character under the vim cursor, so its block sits on `head - 1`.
 */
export function caretCell(mode: PeerMode, anchor: number, head: number, text: { length: number; charCodeAt(i: number): number }): CaretCell {
  const shape = caretShape(mode);
  if (shape === 'bar') return { shape, at: head, eol: false };
  let at = mode === 'visual' && head > anchor ? head - 1 : head;
  at = Math.max(0, Math.min(at, text.length));
  // Never split a surrogate pair: step back onto its high half.
  if (at > 0 && at < text.length && isLow(text.charCodeAt(at)) && isHigh(text.charCodeAt(at - 1))) at -= 1;
  const eol = at >= text.length || text.charCodeAt(at) === 10;
  return { shape, at, eol };
}

/** UTF-16 length of the character starting at `at` (1 or 2). */
export function charLength(text: { length: number; charCodeAt(i: number): number }, at: number): number {
  return at + 1 < text.length && isHigh(text.charCodeAt(at)) && isLow(text.charCodeAt(at + 1)) ? 2 : 1;
}

function isHigh(c: number): boolean {
  return c >= 0xd800 && c <= 0xdbff;
}
function isLow(c: number): boolean {
  return c >= 0xdc00 && c <= 0xdfff;
}

/** The local editor's mode as published. */
export function localPeerMode(vim: boolean, vimMode: string | null | undefined): PeerMode {
  if (!vim) return 'none';
  return peerMode(vimMode === 'plain' ? 'none' : vimMode);
}
