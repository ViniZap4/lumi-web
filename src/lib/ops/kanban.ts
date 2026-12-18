// Obsidian Kanban parser of the planners: the port of go/ops kanban.go,
// itself the port of the web's lib/kanban/kanban.ts (lossless segments;
// SPEC-PARTE2 §5). Kept separate from the view parser so the planner
// semantics follow the Go reference exactly (Go regex classes included).

import { eolOf, lineAt, splitLinesK } from './core.ts';
import { reFMClose, reFMOpen } from './meta.ts';
import { DEFAULT_STATUS_SET, parseCheckbox, statusDone } from '@lumi/lfm/status';

export interface Card {
  index: number;
  lane: number;
  /** Card lines, trailing line break included. */
  start: number;
  end: number;
  raw: string;
  marker: string;
  hasCheckbox: boolean;
  /** Offset of the checkbox character, or -1. */
  checkOffset: number;
  checkLen: number;
  /** Done under the default registry (DONE / CANCELLED). */
  checked: boolean;
  /** The status character ("" without a checkbox). */
  status: string;
  /** "" or ! ? * (compound marker). */
  modifier: string;
  /** After marker + checkbox. */
  textStart: number;
  /** End of the last line's content (no EOL). */
  textEnd: number;
  text: string;
  indent: string;
}

export interface Lane {
  index: number;
  title: string;
  start: number;
  end: number;
  headingEnd: number;
  titleStart: number;
  titleEnd: number;
  complete: boolean;
  cards: Card[];
}

export interface Board {
  text: string;
  format: string; // board | basic | ""
  eol: string;
  frontEnd: number;
  preambleEnd: number;
  lanes: Lane[];
  footerStart: number;
  settings: [number, number];
  marker: string;
  indent: string;
}

// Go's \S is "not [\t\n\f\r ]" (ASCII whitespace only).
export const reLane = /^##(?:[ \t]+(.*?))?[ \t]*$/s;
const reSettings = /^%%[ \t]*kanban:settings/;
/** An indented non-blank line (an orphan continuation). */
export const reIndentedText = /^[ \t]+[^\t\n\f\r ]/;
const reArchive = /^\*\*\*[ \t]*$/;
export const reComplete = /^\*\*Complete\*\*[ \t]*$/;
export const reBlank = /^[ \t]*$/;
const reIndented = /^[ \t]+[^\t\n\f\r ]/;
const reFormatLine = /^kanban-plugin:[ \t]*['"]?(board|basic)['"]?[ \t]*\r?$/;
const reSettingsE = /%%[ \t]*$/;

/** ITEM = /^([-*+])[ \t]+(?:\[(.)\](?=[ \t]|$)[ \t]?)?/ with one BMP char. */
export function itemMatch(s: string): { n: number; marker: string; box: number; boxLen: number } | null {
  if (s === '' || (s[0] !== '-' && s[0] !== '*' && s[0] !== '+')) return null;
  let i = 1;
  while (i < s.length && (s[i] === ' ' || s[i] === '\t')) i++;
  if (i === 1) return null;
  let n = i;
  let box = -1;
  let boxLen = 0;
  const cb = parseCheckbox(s, i);
  if (cb) {
    box = cb.box;
    boxLen = cb.boxLen;
    n = cb.end;
    if (n < s.length && (s[n] === ' ' || s[n] === '\t')) n++;
  }
  return { n, marker: s[0], box, boxLen };
}

/** `kanban-plugin: board|basic` of a frontmatter block's inner text. */
export function kanbanFormatOf(fm: string): string {
  for (const line of fm.split('\n')) {
    const m = reFormatLine.exec(line);
    if (m) return m[1];
  }
  return '';
}

/** A whole file is a kanban board. */
export function isKanbanText(text: string): boolean {
  const ls = splitLinesK(text);
  if (!ls.length || !reFMOpen.test(ls[0].s)) return false;
  for (let i = 1; i < ls.length; i++) {
    if (reFMClose.test(ls[i].s)) return kanbanFormatOf(text.slice(ls[0].end, ls[i].start)) !== '';
  }
  return false;
}

export function commonIndent(lines: string[]): string {
  let ind: string | null = null;
  for (const l of lines) {
    if (reBlank.test(l)) continue;
    let k = 0;
    while (k < l.length && (l[k] === ' ' || l[k] === '\t')) k++;
    const m = l.slice(0, k);
    if (ind == null) {
      ind = m;
      continue;
    }
    let j = 0;
    while (j < ind.length && j < m.length && ind[j] === m[j]) j++;
    ind = ind.slice(0, j);
  }
  return ind ?? '';
}

/** Parses a board (whole file or frontmatter-less body). */
export function parseKanban(text: string): Board {
  const lines = splitLinesK(text);
  const b: Board = {
    text, format: '', eol: eolOf(text), frontEnd: 0, preambleEnd: 0, lanes: [], footerStart: 0, settings: [-1, -1], marker: '-', indent: '',
  };
  let li = 0;
  if (lines.length && reFMOpen.test(lines[0].s)) {
    for (let j = 1; j < lines.length; j++) {
      if (reFMClose.test(lines[j].s)) {
        b.frontEnd = lines[j].end;
        b.format = kanbanFormatOf(text.slice(lines[0].end, lines[j].start));
        li = j + 1;
        break;
      }
    }
  }
  let footerLine = lines.length;
  for (let j = li; j < lines.length; j++) {
    if (reSettings.test(lines[j].s) || reArchive.test(lines[j].s)) {
      footerLine = j;
      break;
    }
  }
  b.footerStart = footerLine < lines.length ? lines[footerLine].start : text.length;
  for (let j = footerLine; j < lines.length; j++) {
    if (!reSettings.test(lines[j].s)) continue;
    let k = j;
    for (let m = j + 1; m < lines.length; m++) {
      k = m;
      if (reSettingsE.test(lines[m].s)) break;
    }
    b.settings = [lines[j].start, lines[k].end];
    // A settings opener on the last line has no inner lines (k == j).
    if (b.format === '' && k > j) {
      const inner = text.slice(lines[j].end, lines[k].start);
      const o = inner.indexOf('{');
      const c = inner.lastIndexOf('}');
      if (o >= 0 && c > o) {
        try {
          const v = JSON.parse(inner.slice(o, c + 1));
          const f = v && typeof v === 'object' && !Array.isArray(v) ? v['kanban-plugin'] : undefined;
          if (f === 'board' || f === 'basic') b.format = f;
        } catch {
          /* not JSON */
        }
      }
    }
    break;
  }

  const markers = new Map<string, number>();
  let firstLane = li;
  while (firstLane < footerLine && !reLane.test(lines[firstLane].s)) firstLane++;
  b.preambleEnd = firstLane < footerLine ? lines[firstLane].start : b.footerStart;
  let j = firstLane;
  while (j < footerLine) {
    const h = lines[j];
    const m = reLane.exec(h.s)!;
    const title = m[1] ?? '';
    let ts = h.cEnd;
    if (title !== '') ts = h.start + 2 + h.s.slice(2).indexOf(title);
    const lane: Lane = {
      index: b.lanes.length, title, start: h.start, end: h.end, headingEnd: h.end, titleStart: ts, titleEnd: ts + title.length, complete: false, cards: [],
    };
    j++;
    while (j < footerLine && !reLane.test(lines[j].s)) {
      const l = lines[j];
      const it = itemMatch(l.s);
      if (!it) {
        if (reComplete.test(l.s)) lane.complete = true;
        j++;
        continue;
      }
      let last = j;
      let k = j + 1;
      while (k < footerLine) {
        if (reIndented.test(lines[k].s)) {
          last = k;
          k++;
          continue;
        }
        if (reBlank.test(lines[k].s)) {
          let nn = k;
          while (nn < footerLine && reBlank.test(lines[nn].s)) nn++;
          if (nn < footerLine && reIndented.test(lines[nn].s) && !reLane.test(lines[nn].s)) {
            k = nn;
            continue;
          }
        }
        break;
      }
      const cont: string[] = [];
      for (let x = j + 1; x <= last; x++) cont.push(lines[x].s);
      const ind = commonIndent(cont);
      if (ind !== '' && b.indent === '') b.indent = ind;
      const tl = [l.s.slice(it.n)];
      for (const c of cont) tl.push(c.startsWith(ind) ? c.slice(ind.length) : c.replace(/^[ \t]+/, ''));
      const cd: Card = {
        index: lane.cards.length, lane: lane.index, start: l.start, end: lines[last].end, raw: text.slice(l.start, lines[last].end),
        marker: it.marker, hasCheckbox: it.box >= 0, checkOffset: -1, checkLen: 0, checked: false, status: '', modifier: '',
        textStart: l.start + it.n, textEnd: lines[last].cEnd, text: tl.join('\n'), indent: ind,
      };
      if (it.box >= 0) {
        cd.checkOffset = l.start + it.box;
        cd.checkLen = it.boxLen;
        cd.status = l.s.slice(it.box, it.box + it.boxLen);
        cd.modifier = parseCheckbox(l.s, it.box - 1)?.modifier ?? '';
        cd.checked = statusDone(DEFAULT_STATUS_SET.of(cd.status));
      }
      markers.set(it.marker, (markers.get(it.marker) ?? 0) + 1);
      lane.cards.push(cd);
      j = last + 1;
    }
    lane.end = j < lines.length ? lines[j].start : text.length;
    b.lanes.push(lane);
  }
  b.marker = '-';
  let best = 0;
  for (const [mk, n] of markers) {
    if (n > best) {
      b.marker = mk;
      best = n;
    }
  }
  if (b.indent === '') b.indent = '\t';
  return b;
}

/** Renders a card in plugin style (kanban.ts cardLines). */
export function cardLines(text: string, checked: boolean, marker: string, indent: string, eol: string): string {
  const parts = text.replace(/\r\n|\r/g, '\n').split('\n');
  const out = [marker + ' [' + (checked ? 'x' : ' ') + '] ' + parts[0]];
  for (const r of parts.slice(1)) out.push(indent + r);
  return out.join(eol);
}

/** A fresh board file (kanban.ts buildKanban); `complete` names the
 *  lanes carrying the `**Complete**` flag. */
export function buildKanban(lanes: readonly string[], complete: ReadonlySet<string>): string {
  let s = '---\n\nkanban-plugin: board\n\n---\n\n';
  for (const l of lanes) {
    s += '## ' + l + '\n\n';
    if (complete.has(l)) s += '**Complete**\n';
    s += '\n\n';
  }
  s += '\n\n%% kanban:settings\n```\n{"kanban-plugin":"board"}\n```\n%%';
  return s;
}

// ---- the low-level planner (kanban-edits.ts) -----------------------------------

export function cardBody(b: Board, c: Card): string {
  return b.text.slice(c.start, c.textEnd);
}

export function cardDeleteRange(b: Board, c: Card): [number, number] {
  if (c.end > c.textEnd) return [c.start, c.end];
  let from = c.start;
  const t = b.text;
  if (from > 0 && t[from - 1] === '\n') {
    if (from > 1 && t[from - 2] === '\r') from -= 2;
    else from--;
  }
  return [from, c.end];
}

export interface Insertion {
  at: number;
  before: string;
  after: string;
}

export function cardInsertion(b: Board, lane: Lane, index: number, skip: Card | null): Insertion {
  const eol = b.eol;
  const t = b.text;
  const list = lane.cards.filter((c) => c !== skip);
  const i = Math.max(0, Math.min(index, list.length));
  if (i < list.length) return { at: list[i].start, before: '', after: eol };
  if (list.length) {
    const last = list[list.length - 1];
    if (last.end > last.textEnd) return { at: last.end, before: '', after: eol };
    return { at: last.end, before: eol, after: '' };
  }
  let at = lane.headingEnd;
  if (at === lane.start || (at === t.length && !t.endsWith('\n'))) return { at: t.length, before: eol + eol, after: '' };
  let blank = false;
  if (at < lane.end) {
    const l = lineAt(t, at);
    if (reBlank.test(t.slice(l.start, l.cEnd))) {
      blank = true;
      at = l.next;
    }
  }
  if (at < lane.end) {
    const l = lineAt(t, at);
    if (reComplete.test(t.slice(l.start, l.cEnd))) at = l.next;
  }
  // Indented lines with no card above them (and blank lines before more
  // of them) would become the new card's continuation lines: land after.
  for (let p = at; p < lane.end; ) {
    const l = lineAt(t, p);
    const s = t.slice(l.start, l.cEnd);
    if (reIndentedText.test(s)) {
      at = l.next;
      blank = true;
    } else if (!reBlank.test(s)) break;
    p = l.next;
  }
  const eofNoBreak = at === t.length && t.length > 0 && !t.endsWith('\n');
  let before = eofNoBreak ? eol : '';
  if (!blank) before += eol;
  return { at, before, after: eofNoBreak ? '' : eol };
}

export function laneInsertion(b: Board, index: number, skip: Lane | null): { at: number; prefix: string } {
  const list = b.lanes.filter((l) => l !== skip);
  const i = Math.max(0, Math.min(index, list.length));
  if (i < list.length) return { at: list[i].start, prefix: '' };
  const at = list.length ? list[list.length - 1].end : b.preambleEnd;
  const before = b.text.slice(0, at);
  const eol = b.eol;
  if (before === '' || before.endsWith(eol + eol)) return { at, prefix: '' };
  if (before.endsWith('\n')) return { at, prefix: eol };
  return { at, prefix: eol + eol };
}

export function laneBlock(b: Board, l: Lane): string {
  const eol = b.eol;
  let raw = b.text.slice(l.start, l.end);
  if (!raw.endsWith('\n')) raw += eol;
  if (!raw.endsWith(eol + eol)) raw += eol;
  return raw;
}
