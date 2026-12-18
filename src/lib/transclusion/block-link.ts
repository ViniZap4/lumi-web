// "Copiar link para este título / bloco" (SPEC-PARTE2 §14): what the
// caret's heading or block is called, and — for a block without an id —
// the ONE minimal ranged edit that gives it one. Pure.

import { BLOCK_MARKER, blockIdsOf, headingAtOrAbove } from '@lumi/lfm/fragment';

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

export interface BlockLinkPlan {
  id: string;
  /** Absent when the block already has an id. */
  change?: TextChange;
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const ATX = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const LIST_ITEM = /^([ \t]*)(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
const QUOTE = /^ {0,3}>/;
const MARKER_ONLY = /^[ \t]*\^([A-Za-z0-9-]+)[ \t]*$/;
const blank = (s: string) => /^[ \t]*$/.test(s);
const indentOf = (l: string) => /^[ \t]*/.exec(l)![0].length;
const isTable = (l: string) => /^\s*\|/.test(l) || /\|\s*$/.test(l.trimEnd()) && l.includes('|');

/** Heading text usable inside `[[…#…]]` (no `[ ] | # ^`). */
export function linkHeadingText(text: string): string {
  return text.replace(/[[\]|#^]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** The heading on the caret's line, else the nearest one above (null: none). */
export function headingForLink(text: string, pos: number): string | null {
  const line = text.slice(0, pos).split('\n').length - 1;
  const h = headingAtOrAbove(text, line);
  const t = h ? linkHeadingText(h.text) : '';
  return t || null;
}

/** 6 lowercase base36 characters. */
export function randomBlockId(rand: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += Math.floor(rand() * 36).toString(36);
  return s;
}

interface Lines {
  lines: string[];
  starts: number[];
  code: boolean[];
  /** For a fence line: [open, close] of its block (close may be -1). */
  fenceOf: Map<number, [number, number]>;
}

function split(text: string): Lines {
  const lines = text.split('\n');
  const starts: number[] = [];
  let off = 0;
  for (const l of lines) {
    starts.push(off);
    off += l.length + 1;
  }
  const code: boolean[] = new Array(lines.length).fill(false);
  const fenceOf = new Map<number, [number, number]>();
  for (let i = 0; i < lines.length; i++) {
    const f = FENCE_OPEN.exec(lines[i]);
    if (!f) continue;
    let j = i + 1;
    for (; j < lines.length; j++) {
      const m = FENCE_OPEN.exec(lines[j]);
      if (m && m[1][0] === f[1][0] && m[1].length >= f[1].length && /^[ \t]*[`~]+[ \t]*$/.test(lines[j])) break;
    }
    const close = j < lines.length ? j : -1;
    const end = close < 0 ? lines.length - 1 : close;
    for (let k = i; k <= end; k++) {
      code[k] = true;
      fenceOf.set(k, [i, close]);
    }
    i = end;
  }
  return { lines, starts, code, fenceOf };
}

/**
 * The block under `pos` and its id. When it has none, `change` appends
 * ` ^id` to its last line (a table or fenced code block gets a blank line
 * and `^id` after it, Obsidian's form). null: no block there (a blank or
 * heading line).
 */
export function planBlockLink(text: string, pos: number, newId: () => string = () => randomBlockId()): BlockLinkPlan | null {
  const s = split(text);
  const { lines, starts, code } = s;
  const L = Math.min(lines.length - 1, text.slice(0, pos).split('\n').length - 1);
  const endOf = (i: number) => starts[i] + lines[i].length;
  const taken = new Set(blockIdsOf(text));
  const fresh = () => {
    let id = newId();
    for (let n = 0; taken.has(id) && n < 50; n++) id = newId();
    return id;
  };
  /** A marker-only line right after `end` (one blank line allowed). */
  const markerAfter = (end: number): string | null => {
    let k = end + 1;
    if (k < lines.length && blank(lines[k])) k++;
    const m = k < lines.length && !code[k] ? MARKER_ONLY.exec(lines[k]) : null;
    return m ? m[1] : null;
  };
  const own = (i: number): string | null => {
    const m = BLOCK_MARKER.exec(lines[i]);
    return m ? m[1] : null;
  };
  const after = (end: number): BlockLinkPlan => {
    const id = markerAfter(end);
    if (id) return { id };
    const nid = fresh();
    return { id: nid, change: { from: endOf(end), to: endOf(end), insert: `\n\n^${nid}` } };
  };
  const inline = (end: number): BlockLinkPlan => {
    const id = own(end) ?? markerAfter(end);
    if (id) return { id };
    const nid = fresh();
    const trail = /[ \t]*$/.exec(lines[end])![0].length;
    return { id: nid, change: { from: endOf(end) - trail, to: endOf(end), insert: ` ^${nid}` } };
  };

  if (code[L]) {
    const [, close] = s.fenceOf.get(L)!;
    return close < 0 ? null : after(close);
  }
  const marker = MARKER_ONLY.exec(lines[L]);
  if (marker) return { id: marker[1] };
  if (blank(lines[L]) || ATX.test(lines[L])) return null;

  const stop = (i: number) => i < 0 || i >= lines.length || blank(lines[i]) || ATX.test(lines[i]) || code[i];

  if (QUOTE.test(lines[L])) {
    let end = L;
    while (end + 1 < lines.length && !code[end + 1] && QUOTE.test(lines[end + 1])) end++;
    return inline(end);
  }
  if (isTable(lines[L])) {
    let end = L;
    while (!stop(end + 1) && lines[end + 1].includes('|')) end++;
    return after(end);
  }
  // List item (the caret's own item), else the paragraph.
  let S = L;
  while (!LIST_ITEM.test(lines[S]) && !stop(S - 1) && !QUOTE.test(lines[S - 1])) S--;
  if (LIST_ITEM.test(lines[S])) {
    // The item's own text: its first line plus continuation lines (no children).
    const ind = indentOf(lines[S]);
    let end = S;
    while (!stop(end + 1) && !LIST_ITEM.test(lines[end + 1]) && indentOf(lines[end + 1]) > ind) end++;
    const id = own(end);
    if (id) return { id };
    const nid = fresh();
    const trail = /[ \t]*$/.exec(lines[end])![0].length;
    return { id: nid, change: { from: endOf(end) - trail, to: endOf(end), insert: ` ^${nid}` } };
  }
  let end = L;
  while (!stop(end + 1) && !LIST_ITEM.test(lines[end + 1]) && !QUOTE.test(lines[end + 1]) && !MARKER_ONLY.test(lines[end + 1])) end++;
  return inline(end);
}
