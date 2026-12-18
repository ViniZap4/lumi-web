// Note fragments for transclusion and heading / block links
// (SPEC-LFM 1.2 §3.16, SPEC-PARTE2 §14). Pure and DOM-free: every
// client implements the same functions against spec/vectors/transclusion.
//
//   fragment(body, subpath)  the markdown a `![[note#subpath]]` shows
//   slug(text)               GitHub-style heading slug
//   parseSubpath(s)          `Título` / `A#B` / `^id` → a typed ref
//   locate(body, ref)        the 0-based line range of that fragment
//
// Line based on purpose: the Mac and the TUI use other markdown
// parsers, and a line scan with fence tracking is the part all three
// can implement identically.

export type FragmentRef =
  | { kind: 'heading'; path: string[] }
  | { kind: 'block'; id: string };

export interface HeadingLine {
  /** 0-based line index in the body. */
  line: number;
  level: number;
  /** Heading text as written: markers and closing `#`s removed, trimmed. */
  text: string;
}

export interface LineRange {
  /** First line (0-based, inclusive). */
  start: number;
  /** Last line (0-based, inclusive). */
  end: number;
  /** Leading whitespace characters removed from every line (list items). */
  dedent: number;
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const ATX = /^ {0,3}(#{1,6})(?=[ \t]|$)(.*)$/;
const LIST_ITEM = /^([ \t]*)(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
const QUOTE = /^ {0,3}>/;
/** A block id at the end of a line (LFM 1.2 §3.16). */
export const BLOCK_MARKER = /(?:^|[ \t])\^([A-Za-z0-9-]+)[ \t]*$/;
const MARKER_ONLY = /^[ \t]*\^([A-Za-z0-9-]+)[ \t]*$/;

interface Scan {
  lines: string[];
  /** Inside a fenced code block, fence lines included. */
  code: boolean[];
  /** For a closing fence line: its opening line. */
  openOf: Map<number, number>;
  heading: (HeadingLine | null)[];
}

/** §2.1 normalisation (BOM, CR) — bodies from the API are already split. */
function normalise(body: string): string {
  return (body ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}

function scan(body: string): Scan {
  const lines = normalise(body).split('\n');
  const code: boolean[] = [];
  const openOf = new Map<number, number>();
  const heading: (HeadingLine | null)[] = [];
  let fence: string | null = null;
  let open = -1;
  lines.forEach((l, i) => {
    if (fence) {
      code.push(true);
      heading.push(null);
      const m = FENCE_CLOSE.exec(l);
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length) {
        openOf.set(i, open);
        fence = null;
      }
      return;
    }
    const f = FENCE_OPEN.exec(l);
    if (f && !(f[1][0] === '`' && l.slice(l.indexOf(f[1]) + f[1].length).includes('`'))) {
      fence = f[1];
      open = i;
      code.push(true);
      heading.push(null);
      return;
    }
    code.push(false);
    heading.push(atx(l, i));
  });
  return { lines, code, openOf, heading };
}

function atx(l: string, i: number): HeadingLine | null {
  const m = ATX.exec(l);
  if (!m) return null;
  let text = m[2].trim();
  // Closing sequence: a run of `#` preceded by a space (or the whole text).
  text = text.replace(/(^|[ \t]+)#+[ \t]*$/, '').trim();
  return { line: i, level: m[1].length, text };
}

const blank = (s: string) => /^[ \t]*$/.test(s);

/** ATX headings outside fenced code, in document order. */
export function headingsOf(body: string): HeadingLine[] {
  return scan(body).heading.filter((h): h is HeadingLine => h !== null);
}

/** Block ids (`^id` at a line end, outside code and headings), in order. */
export function blockIdsOf(body: string): string[] {
  const s = scan(body);
  const out: string[] = [];
  s.lines.forEach((l, i) => {
    if (s.code[i] || s.heading[i]) return;
    const m = BLOCK_MARKER.exec(l);
    if (m) out.push(m[1]);
  });
  return out;
}

/**
 * GitHub-style slug: lowercase; drop every character that is not a
 * letter, mark, number, `_`, `-` or space; each space becomes `-`.
 * Unicode letters stay (`Título` → `título`). No de-duplication suffix.
 */
export function slug(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}_\- ]/gu, '').replace(/ /g, '-');
}

/** Case- and accent-insensitive form (NFD, marks dropped, lowercase, spaces collapsed). */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** `Título` / `A#B` / `^id` (the part after the first `#`) → a ref; null = whole note. */
export function parseSubpath(sub: string | null | undefined): FragmentRef | null {
  const s = (sub ?? '').trim();
  if (!s) return null;
  if (s.startsWith('^')) {
    const id = s.slice(1).trim();
    return id ? { kind: 'block', id } : null;
  }
  const path = s.split('#').map((p) => p.trim()).filter(Boolean);
  return path.length ? { kind: 'heading', path } : null;
}

/**
 * Index of the heading a heading path names in a flat, ordered list of
 * headings (rendered DOM headings, an outline): the same nested search
 * and match tiers as fragment(). -1 when absent.
 */
export function findHeadingPath(list: readonly { level: number; text: string }[], path: readonly string[]): number {
  let lo = 0;
  let hi = list.length;
  let found = -1;
  for (const seg of path) {
    const cands = list.slice(lo, hi);
    const h = matchHeading(cands, seg);
    if (!h) return -1;
    found = lo + cands.indexOf(h);
    let end = found + 1;
    while (end < hi && list[end].level > list[found].level) end++;
    lo = found + 1;
    hi = end;
  }
  return found;
}

/** First heading in `cands` matching `q`: exact, then folded, then by slug. */
function matchHeading<H extends { text: string }>(cands: readonly H[], q: string): H | null {
  const exact = cands.find((h) => h.text === q);
  if (exact) return exact;
  const fq = fold(q);
  const folded = cands.find((h) => fold(h.text) === fq);
  if (folded) return folded;
  const sq = fold(slug(q));
  if (!sq) return null;
  return cands.find((h) => fold(slug(h.text)) === sq) ?? null;
}

function sectionEnd(s: Scan, h: HeadingLine, limit: number): number {
  for (let j = h.line + 1; j <= limit; j++) {
    const o = s.heading[j];
    if (o && o.level <= h.level) return j - 1;
  }
  return limit;
}

function locateIn(s: Scan, ref: FragmentRef): LineRange | null {
  if (ref.kind === 'heading') {
    let lo = 0;
    let hi = s.lines.length - 1;
    let found: LineRange | null = null;
    for (const seg of ref.path) {
      const cands: HeadingLine[] = [];
      for (let i = lo; i <= hi; i++) {
        const h = s.heading[i];
        if (h) cands.push(h);
      }
      const h = matchHeading(cands, seg);
      if (!h) return null;
      const end = sectionEnd(s, h, hi);
      found = { start: h.line, end, dedent: 0 };
      lo = h.line + 1;
      hi = end;
    }
    return found;
  }
  return locateBlock(s, ref.id);
}

function locateBlock(s: Scan, id: string): LineRange | null {
  const { lines, code, heading } = s;
  let L = -1;
  for (let i = 0; i < lines.length; i++) {
    if (code[i] || heading[i]) continue;
    const m = BLOCK_MARKER.exec(lines[i]);
    if (m && m[1] === id) {
      L = i;
      break;
    }
  }
  if (L < 0) return null;
  const stop = (i: number) => i < 0 || blank(lines[i]) || !!heading[i] || code[i];

  // A marker alone on its line names the block above it.
  if (MARKER_ONLY.test(lines[L])) {
    let k = L - 1;
    while (k >= 0 && blank(lines[k])) k--;
    if (k < 0) return null;
    if (s.openOf.has(k)) return { start: s.openOf.get(k)!, end: k, dedent: 0 };
    if (heading[k] || code[k]) return heading[k] ? { start: k, end: k, dedent: 0 } : null;
    let start = k;
    while (!stop(start - 1)) start--;
    return { start, end: k, dedent: 0 };
  }

  // Quote / callout: the contiguous run of `>` lines around the marker.
  if (QUOTE.test(lines[L])) {
    let start = L;
    let end = L;
    while (start > 0 && !code[start - 1] && QUOTE.test(lines[start - 1])) start--;
    while (end + 1 < lines.length && !code[end + 1] && QUOTE.test(lines[end + 1])) end++;
    return { start, end, dedent: 0 };
  }

  // Paragraph, or the list item it belongs to (with its children).
  let s0 = L;
  for (;;) {
    if (LIST_ITEM.test(lines[s0])) return listItem(s, s0);
    if (stop(s0 - 1) || QUOTE.test(lines[s0 - 1])) return { start: s0, end: L, dedent: 0 };
    s0--;
  }
}

function indentOf(l: string): number {
  return /^[ \t]*/.exec(l)![0].length;
}

function listItem(s: Scan, start: number): LineRange {
  const ind = indentOf(s.lines[start]);
  let end = start;
  for (let j = start + 1; j < s.lines.length; j++) {
    const l = s.lines[j];
    if (blank(l)) continue;
    if (indentOf(l) <= ind) break;
    end = j;
  }
  return { start, end, dedent: ind };
}

/** The line range `ref` selects in `body` (null: not found). */
export function locate(body: string, ref: FragmentRef): LineRange | null {
  return locateIn(scan(body), ref);
}

function trimEnd(s: string): string {
  return s.replace(/[ \t\n]+$/, '');
}

function cut(lines: string[], r: LineRange): string {
  const out = lines.slice(r.start, r.end + 1).map((l) => {
    if (!r.dedent) return l;
    const lead = indentOf(l);
    return l.slice(Math.min(lead, r.dedent));
  });
  return trimEnd(out.join('\n'));
}

/**
 * The markdown a transclusion shows. `subpath` is what follows the
 * first `#` of the target (`Título`, `A#B`, `^id`), empty / absent for
 * the whole note. null = the heading or block does not exist. The body
 * is the note without frontmatter.
 */
export function fragment(body: string, subpath?: string | null): string | null {
  const ref = parseSubpath(subpath);
  const s = scan(body);
  if (!ref) {
    let i = 0;
    while (i < s.lines.length && blank(s.lines[i])) i++;
    return trimEnd(s.lines.slice(i).join('\n'));
  }
  const r = locateIn(s, ref);
  return r ? cut(s.lines, r) : null;
}

/** Heading under or above `line` (the caret's section), else null. */
export function headingAtOrAbove(body: string, line: number): HeadingLine | null {
  const hs = headingsOf(body);
  let best: HeadingLine | null = null;
  for (const h of hs) {
    if (h.line <= line) best = h;
    else break;
  }
  return best;
}
