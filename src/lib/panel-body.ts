// The floating panel's body helpers (SPEC-QUADRO-VIVO §11, LUMI-271/272):
// "the panel IS the note". The body renders interactive (task toggles,
// status picker, due chips) without its title line and without the
// comments section (the conversation line shows it, §10.5).
// Blanking keeps the line numbers, so a rendered task maps back to the
// full text by its line. Pure; no DOM, no Svelte.

import { taskMarkerInfo } from './markdown.ts';
import { hideCommentSection } from './comment-section.ts';

/** The body the panel renders: a leading H1 that repeats the title
 *  (`titleH1Lines`) and the comments section (comment-section.ts, the
 *  book's `heading`) blanked; a comment callout outside the section
 *  renders in place. Same lines and offsets as `body`. */
export function panelBodySource(body: string, heading = '', title: string | null = null): string {
  return hideTitleH1(hideCommentSection(body, heading), title);
}

// ---- Reading first (SPEC-QUADRO-VIVO §11): the repeated title H1 and the
// entry caret, held to spec/vectors/panelread (Go reference go/panelread).

/** Title comparison form: whitespace runs collapsed, trimmed, Unicode
 *  lower case (simple mapping, not locale-aware). */
export function foldTitle(s: string): string {
  return s.replace(/\s+/g, ' ').trim().toLowerCase();
}

/** A heading's plain text: a closing `#` run removed only after a space or
 *  tab (CommonMark: `C#` keeps it), links / wikilinks as their visible
 *  text, `*`, backticks, `~~`, `==` dropped (`_` stays). */
export function headingText(raw: string): string {
  return raw
    .replace(/(?:^|[ \t]+)#+[ \t]*$/, '')
    .replace(/!?\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g, (_m, a: string, b?: string) => (b ? b : a))
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*|`|~~|==/g, '');
}

/** Whether a heading's text equals the title. */
export function sameTitle(heading: string, title: string): boolean {
  const t = foldTitle(title);
  return t !== '' && foldTitle(headingText(heading)) === t;
}

const ATX_H1 = /^ {0,3}#(?:[ \t]+(.*?))?[ \t]*$/;
const SETEXT_H1 = /^ {0,3}=+[ \t]*$/;
const SETEXT_ANY = /^ {0,3}(?:=+|-+)[ \t]*$/;
/** A line that opens a block other than a paragraph. */
const BLOCK_START = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|[-*+][ \t]|\d{1,9}[.)][ \t]|>|```|~~~|\||<|\$\$|!\[\[|(?:-[ \t]*){3,}$|(?:\*[ \t]*){3,}$|(?:_[ \t]*){3,}$)/;
const FENCE = /^ {0,3}(```+|~~~+)/;
const isBlank = (l: string) => l.trim() === '';
const splitLines = (body: string) => body.split('\n').map((l) => l.replace(/\r$/, ''));

/** The 0-based, half-open lines of a first-block H1 (ATX, or a one-line
 *  setext heading with its `===`) equal to `title`; null otherwise. */
export function titleH1Lines(body: string, title: string | null | undefined): { start: number; end: number } | null {
  if (!title || foldTitle(title) === '') return null;
  const lines = splitLines(body);
  let i = 0;
  while (i < lines.length && isBlank(lines[i])) i++;
  if (i === lines.length) return null;
  const atx = ATX_H1.exec(lines[i]);
  if (atx) return sameTitle(atx[1] ?? '', title) ? { start: i, end: i + 1 } : null;
  if (i + 1 < lines.length && SETEXT_H1.test(lines[i + 1]) && !BLOCK_START.test(lines[i]) && sameTitle(lines[i], title)) return { start: i, end: i + 2 };
  return null;
}

/** `body` with a title-repeating first H1 blanked (same lines and offsets). */
export function hideTitleH1(body: string, title: string | null | undefined): string {
  const h = titleH1Lines(body, title);
  if (!h) return body;
  const lines = body.split('\n');
  for (let k = h.start; k < h.end; k++) lines[k] = lines[k].replace(/[^\r]/g, ' ');
  return lines.join('\n');
}

/** The offset (UTF-16) of the last code point of `t` from `start`. */
function lastCodePoint(t: string, start: number): number {
  if (!t) return start;
  const cps = Array.from(t);
  return start + t.length - cps[cps.length - 1].length;
}

/** Where a keyboard entry puts the caret (the character vim Normal sits
 *  on): the last character of the first paragraph after a hidden title;
 *  headings (ATX, setext), lists, quotes, tables, breaks, fences, `$$`,
 *  HTML blocks and `![[embed]]` lines are not paragraphs. Else the first
 *  non-blank line's last character; else the body's last (only a title);
 *  else 0. */
export function entryCaret(body: string, title: string | null | undefined): number {
  const raw = body.split('\n');
  const lines = splitLines(body);
  const starts: number[] = [];
  let off = 0;
  for (const l of raw) {
    starts.push(off);
    off += l.length + 1;
  }
  const lastChar = (k: number) => lastCodePoint(lines[k].replace(/[ \t]+$/, ''), starts[k]);
  const h = titleH1Lines(body, title);
  let first = -1;
  for (let k = h ? h.end : 0; k < lines.length; k++) {
    const l = lines[k];
    if (isBlank(l)) continue;
    if (first < 0) first = k;
    const f = FENCE.exec(l);
    if (f) {
      const mark = f[1].slice(0, 3);
      for (k++; k < lines.length && !lines[k].trimStart().startsWith(mark); k++);
      continue;
    }
    const t = l.trim();
    if (t.startsWith('$$')) {
      if (!(t.length > 4 && t.endsWith('$$'))) for (k++; k < lines.length && !lines[k].includes('$$'); k++);
      continue;
    }
    if (l.replace(/^ +/, '').startsWith('<')) {
      while (k + 1 < lines.length && !isBlank(lines[k + 1])) k++;
      continue;
    }
    if (BLOCK_START.test(l)) continue;
    let e = k;
    while (e + 1 < lines.length && !isBlank(lines[e + 1]) && !BLOCK_START.test(lines[e + 1]) && !SETEXT_ANY.test(lines[e + 1])) e++;
    if (e + 1 < lines.length && SETEXT_ANY.test(lines[e + 1])) {
      k = e + 1; // a setext heading, not a paragraph
      continue;
    }
    return lastChar(e);
  }
  if (first >= 0) return lastChar(first);
  if (h) return lastCodePoint(body.replace(/\s+$/, ''), 0);
  return 0;
}

function lineOf(text: string, offset: number): number {
  let n = 0;
  for (let i = text.indexOf('\n'); i >= 0 && i < offset; i = text.indexOf('\n', i + 1)) n++;
  return n;
}

/** The index in `full` of the rendered task `index` of `shown` (a blanked
 *  copy with the same lines); -1 when it is gone. */
export function mapTaskIndex(shown: string, full: string, index: number): number {
  const m = taskMarkerInfo(shown)[index];
  if (!m) return -1;
  const line = lineOf(shown, m.box);
  const col = m.box - (shown.lastIndexOf('\n', m.box - 1) + 1);
  return taskMarkerInfo(full).findIndex((x) => lineOf(full, x.box) === line && x.box - (full.lastIndexOf('\n', x.box - 1) + 1) === col);
}

/** A card / issue body's internal links, in order, deduplicated: wikilinks
 *  (`[[a]]`, `[[a|b]]`, `[[a#h]]`, not embeds) and relative markdown links
 *  to `.md` notes. External URLs are not supporting notes. */
export function noteLinksIn(text: string): { target: string; raw: string }[] {
  const out: { target: string; raw: string }[] = [];
  const seen = new Set<string>();
  const push = (target: string, raw: string) => {
    const t = target.trim();
    if (!t || seen.has(t.toLowerCase())) return;
    seen.add(t.toLowerCase());
    out.push({ target: t, raw });
  };
  const src = text.replace(/```[\s\S]*?```|`[^`\n]*`/g, (m) => ' '.repeat(m.length));
  for (const m of src.matchAll(/(!?)\[\[([^\]\n|#^]+)(?:[#^][^\]\n|]*)?(?:\|[^\]\n]*)?\]\]|(!?)\[[^\]\n]*\]\(([^)\s]+\.md)(?:#[^)\s]*)?\)/g)) {
    if (m[1] === '!' || m[3] === '!') continue;
    if (m[2] != null) push(m[2], m[0]);
    else if (m[4] != null && !/^[a-z][a-z0-9+.-]*:/i.test(m[4])) {
      let t = m[4];
      try {
        t = decodeURIComponent(t);
      } catch {
        /* keep as written */
      }
      push(t.replace(/^\.\//, '').replace(/\.md$/, ''), m[0]);
    }
  }
  return out;
}

/** The task counts of a card's text (header progress): done / doing /
 *  to-do / cancelled by status type, late = open with a 📅 before today. */
export function textTaskCounts(text: string, typeOf: (sym: string) => string, today: string): { done: number; doing: number; todo: number; canceled: number; late: number } {
  const r = { done: 0, doing: 0, todo: 0, canceled: 0, late: 0 };
  const lines = text.split('\n');
  for (const m of taskMarkerInfo(text)) {
    const t = typeOf(m.symbol);
    if (t === 'NON_TASK') continue;
    if (t === 'DONE') r.done++;
    else if (t === 'CANCELLED') r.canceled++;
    else {
      if (t === 'IN_PROGRESS') r.doing++;
      else r.todo++;
      const due = /📅\s*(\d{4}-\d{2}-\d{2})/u.exec(lines[lineOf(text, m.box)] ?? '')?.[1];
      if (due && due < today) r.late++;
    }
  }
  return r;
}

/** A card whose whole text is one link or embed of a note (`[[nota]]`,
 *  `![[nota]]`, `[t](nota.md)`; LUMI-235): its target (a wikilink name,
 *  or a relative `.md` path with `md: true`), else null. */
export function linkOnlyTarget(text: string): { target: string; md: boolean } | null {
  const t = text.trim();
  let m = /^!?\[\[([^\]\n|#^]+)(?:[#^][^\]\n|]*)?(?:\|[^\]\n]*)?\]\]$/.exec(t);
  if (m) return { target: m[1].trim(), md: false };
  m = /^!?\[[^\]\n]*\]\(<?([^)<>\n]+?\.md)>?(?:#[^)\s]*)?\)$/.exec(t);
  if (!m || /^[a-z][a-z0-9+.-]*:/i.test(m[1])) return null;
  let p = m[1];
  try {
    p = decodeURIComponent(p);
  } catch {
    /* keep as written */
  }
  return { target: p, md: true };
}

/** Resolve a `linkOnlyTarget` against the book's notes: a relative `.md`
 *  path from `fromPath`'s folder, a wikilink by path, title, then name. */
export function resolveLinkOnly<N extends { path: string; title?: string | null }>(notes: readonly N[], link: { target: string; md: boolean }, fromPath: string): N | null {
  const norm = (p: string) => p.toLowerCase().replace(/\.md$/i, '');
  if (link.md) {
    const parts = fromPath.split('/').slice(0, -1);
    for (const seg of link.target.split('/')) {
      if (seg === '..') parts.pop();
      else if (seg !== '.' && seg !== '') parts.push(seg);
    }
    const want = norm(parts.join('/'));
    return notes.find((n) => norm(n.path) === want) ?? null;
  }
  const want = norm(link.target.trim());
  if (!want) return null;
  const base = (p: string) => p.slice(p.lastIndexOf('/') + 1);
  return notes.find((n) => norm(n.path) === want) ?? notes.find((n) => (n.title ?? '').trim().toLowerCase() === want) ?? notes.find((n) => base(norm(n.path)) === want) ?? null;
}

/** A double click in the rendered body (SPEC-QUADRO-VIVO §11 "Reading
 *  first"): the clicked block's first source line (its text, for finding
 *  it again) and the clicked text node's text around the click. */
export interface ClickSpot {
  line: number;
  lineText: string;
  after: string;
  before: string;
}

/** The offset of a `ClickSpot` in `text` (the live window, which can be
 *  a few lines off the rendered source): the clicked line found by its
 *  text nearest to `spot.line`, then the clicked characters inside the
 *  block; else that line's start. */
export function spotOffset(text: string, spot: ClickSpot): number {
  const lines = text.split('\n');
  let best = -1;
  for (let i = 0; i < lines.length; i++) if (lines[i] === spot.lineText && (best < 0 || Math.abs(i - spot.line) < Math.abs(best - spot.line))) best = i;
  if (best < 0) best = Math.max(0, Math.min(spot.line, lines.length - 1));
  let start = 0;
  for (let i = 0; i < best; i++) start += lines[i].length + 1;
  const block = lines.slice(best, best + 40).join('\n');
  // The text around the click, both sides first (a word that repeats in
  // the block is found where the click was), then each side alone.
  let i = -1;
  if (spot.before.trim() && spot.after.trim()) {
    const j = block.indexOf(spot.before + spot.after);
    if (j >= 0) i = j + spot.before.length;
  }
  if (i < 0 && spot.before.trim()) {
    const j = block.indexOf(spot.before);
    if (j >= 0) i = j + spot.before.length;
  }
  if (i < 0 && spot.after.trim()) i = block.indexOf(spot.after);
  return start + Math.max(0, i);
}
