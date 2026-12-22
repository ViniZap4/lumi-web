// links.convert and note.move (SPEC-OPS §7.8; links contract 2026-12-02),
// port of go/ops links.go, links_scan.go and links_ops.go. Multi-note
// planners over the book: `notes` holds the texts they may rewrite,
// `paths` every file of the book (resolution). One minimal hunk per link.
//
// Resolution reuses the app's resolver (../link-resolve.ts, held to the
// same vectors/links as go/ops/links.go); Go compares NFD keys, the web
// NFC — canonical equivalence is the same relation.

import { ErrConflict, ErrInvalidArgs, ErrNotFound, ErrWrongKind, argsObj, errf, oneLine, trimSpace, type PlanCtx } from './core.ts';
import { diffRange, type Edit } from './edits.ts';
import { findFrontmatter, readFrontmatter } from './meta.ts';
import { decodeTarget, escapeDestPath, escapeFragTicks, joinPath, linkTargetPath, notScheme, resolveLinkDetail, resolveMarkdownHref } from '../link-resolve.ts';
import type { MultiIn, RawStep } from './plan.ts';

export const LinkStyleMarkdown = 'markdown';
export const LinkStyleWiki = 'wiki';

type Inp = Required<MultiIn>;

// ---- the index -------------------------------------------------------------------

interface P {
  path: string;
}

/** The book's files prepared for resolution (paths as given). */
export class LinkIndex {
  private readonly items: P[];
  private readonly byKey: Map<string, string>;

  constructor(paths: readonly string[]) {
    this.items = paths.map((path) => ({ path }));
    this.byKey = new Map();
    for (const p of paths) {
      const k = joinPath('', p).normalize('NFC');
      if (k && !this.byKey.has(k)) this.byKey.set(k, p);
    }
  }

  has(p: string): boolean {
    return this.byKey.has(joinPath('', p).normalize('NFC'));
  }

  /** A wikilink / embed target (fragment and alias may be attached). */
  resolve(from: string, target: string): { path: string; ambiguous: boolean } | null {
    const r = resolveLinkDetail(this.items, from, target);
    return r.item ? { path: r.item.path, ambiguous: r.candidates.length > 1 } : null;
  }

  /** A book-relative path value, EXACTLY (SPEC-PROJECTS-V2 §3.4): a
   *  missing `.md` is added, a leading `/` or `./` dropped, NFC compared;
   *  then case-insensitively when that is unique (ambiguous otherwise). */
  resolvePath(raw: string): { path: string; ambiguous: boolean } | null {
    let t = trimSpace(raw);
    if (t.startsWith('./')) t = t.slice(2);
    t = t.replace(/^\/+/, '');
    if (t === '') return null;
    if (!t.toLowerCase().endsWith('.md')) t += '.md';
    const k = joinPath('', t).normalize('NFC');
    const p = this.byKey.get(k);
    if (p !== undefined) return { path: p, ambiguous: false };
    const lw = k.toLowerCase();
    let hit = '';
    let n = 0;
    for (const it of this.items) {
      if (joinPath('', it.path).normalize('NFC').toLowerCase() === lw && it.path !== hit) {
        hit = it.path;
        n++;
      }
    }
    if (n === 0) return null;
    if (n === 1) return { path: hit, ambiguous: false };
    return { path: '', ambiguous: true };
  }

  /** A markdown destination, exact (note folder; `/` = book root). */
  resolveMarkdown(from: string, dest: string): string | null {
    let t = trimSpace(dest);
    if (t.startsWith('<') && t.endsWith('>')) t = t.slice(1, -1);
    t = unescapeMD(t);
    const cut = t.search(/[#?]/);
    if (cut >= 0) t = t.slice(0, cut);
    if (!t) return null;
    return resolveMarkdownHref(this.items, from, t)?.path ?? null;
  }

  /** Shortest path suffix (no `.md`) that resolves from `from` to `target`
   *  with no other candidate; the rooted `/path` otherwise. null when the
   *  path cannot be a wikilink. */
  shortestWikiTarget(from: string, target: string): string | null {
    const name = linkName(target);
    if (!wikiSafe(name)) return null;
    const segs = name.split('/');
    for (let k = 1; k <= segs.length; k++) {
      const cand = segs.slice(segs.length - k).join('/');
      const r = this.resolve(from, cand);
      if (r && !r.ambiguous && r.path === target) return cand;
    }
    return '/' + name;
  }

  /** The book-root path (no `.md`), rooted only when it would land elsewhere. */
  fullWikiTarget(from: string, target: string): string | null {
    const name = linkName(target);
    if (!wikiSafe(name)) return null;
    const r = this.resolve(from, name);
    if (r && !r.ambiguous && r.path === target) return name;
    return '/' + name;
  }

  /** The shortest suffix of `target` a wikilink can hold that resolves to it
   *  without ambiguity, for a path with no full form (`![[x]]` for `C#/x.md`). */
  safeWikiSuffix(from: string, target: string): string | null {
    const segs = linkName(target).split('/');
    for (let k = segs.length - 1; k >= 0 && wikiSafe(segs[k]); k--) {
      const cand = segs.slice(k).join('/');
      const r = this.resolve(from, cand);
      if (r && !r.ambiguous && r.path === target) return cand;
    }
    return null;
  }

  /** `[[shortest#frag|alias]]` (alias omitted when empty or equal). */
  wikiLink(from: string, target: string, alias: string, frag: string, hasFrag: boolean): string | null {
    const t = this.shortestWikiTarget(from, target);
    if (t == null) return null;
    let s = t;
    if (hasFrag) s += '#' + frag;
    if (alias !== '' && alias !== s) {
      if (alias.includes('|') || alias.includes(']]') || /[\r\n]/.test(alias)) return null;
      s += '|' + alias;
    }
    return '[[' + s + ']]';
  }

  /** A link to `target` written in `from` in `style` (label '' = stem). */
  noteLink(style: string, from: string, target: string, label: string): string {
    if (label === '') label = linkStem(target);
    if (style === LinkStyleWiki) {
      const s = this.wikiLink(from, target, label, '', false);
      if (s != null) return s;
    }
    return markdownLink(from, target, label, '', false);
  }
}

// ---- generation ------------------------------------------------------------------

const linkName = (p: string): string => (p.endsWith('.md') ? p.slice(0, -3) : p);
const wikiSafe = (s: string): boolean => !/[|#[\]\r\n]/.test(s);

function dirOf(p: string): string {
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
}

function pathBase(p: string): string {
  const s = p.replace(/\/+$/, '');
  if (s === '') return p === '' ? '.' : '/';
  return s.slice(s.lastIndexOf('/') + 1);
}

function pathExt(p: string): string {
  for (let i = p.length - 1; i >= 0 && p[i] !== '/'; i--) if (p[i] === '.') return p.slice(i);
  return '';
}

/** File name without `.md` / `.canvas`. */
export function linkStem(p: string): string {
  const b = pathBase(p);
  for (const e of ['.md', '.canvas']) if (b.endsWith(e)) return b.slice(0, -e.length);
  return b;
}

/** `target` relative to `from`'s folder (`../` allowed). */
export function relLinkPath(from: string, target: string): string {
  const fd = dirOf(from);
  const a = fd ? fd.split('/') : [];
  const b = target.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return [...Array<string>(a.length - i).fill('..'), ...b.slice(i)].join('/');
}

const escAngle = (d: string): string => d.replace(/[\\<>]/g, (c) => '\\' + c);

/** `<…>` (escaping `\ < >`) when the destination holds a space, a paren,
 *  `<`, `>` or a tab (or is empty); else bare with `\` doubled. */
export function wrapDest(d: string): string {
  if (/[ ()<>\t]/.test(d) || d === '') return '<' + escAngle(d) + '>';
  return d.replaceAll('\\', '\\\\');
}

/** The destination of a markdown link to `target` written in `from`. */
export function markdownDest(from: string, target: string, frag: string, hasFrag: boolean): string {
  let d = escapeDestPath(relLinkPath(from, target));
  if (hasFrag) d += '#' + escapeFragTicks(frag);
  return wrapDest(d);
}

/** Escapes a label for `[label](…)`. */
export function markdownLabel(s: string): string {
  return s.replace(/[\\[\]`]/g, (c) => '\\' + c).replace(/[\r\n]/g, ' ');
}

export function markdownLink(from: string, target: string, label: string, frag: string, hasFrag: boolean): string {
  return '[' + markdownLabel(label) + '](' + markdownDest(from, target, frag, hasFrag) + ')';
}

/** CommonMark backslash escapes (ASCII punctuation) removed. */
export function unescapeMD(s: string): string {
  if (!s.includes('\\')) return s;
  return s.replace(/\\([!-/:-@[-`{-~])/g, '$1');
}

// ---- the scanner -----------------------------------------------------------------

export interface LinkRef {
  start: number;
  end: number;
  wiki: boolean;
  embed: boolean;
  target: string;
  frag: string;
  hasFrag: boolean;
  alias: string;
  hasAlias: boolean;
  /** The first separator is `\|`: a link in a table cell. */
  cell: boolean;
  targetStart: number;
  targetEnd: number;
  label: string;
  dest: string;
  destStart: number;
  destEnd: number;
  angle: boolean;
}

const blank = (): LinkRef => ({
  start: 0, end: 0, wiki: false, embed: false, target: '', frag: '', hasFrag: false, alias: '', hasAlias: false, cell: false,
  targetStart: 0, targetEnd: 0, label: '', dest: '', destStart: 0, destEnd: 0, angle: false,
});

/** Every wikilink, embed and inline markdown link from offset `from`
 *  (not in fenced code or code spans; `\[` is text). */
export function scanLinks(text: string, from: number): LinkRef[] {
  const out: LinkRef[] = [];
  let fence = '';
  let fenceLen = 0;
  for (let pos = from; pos < text.length; ) {
    let end = text.indexOf('\n', pos);
    let next: number;
    if (end >= 0) next = end + 1;
    else {
      end = text.length;
      next = text.length;
    }
    const line = text.slice(pos, end);
    const f = fenceOpen(line);
    if (f) {
      if (fence === '') {
        fence = f.ch;
        fenceLen = f.n;
      } else if (f.ch === fence && f.n >= fenceLen && trimSpace(trimLeftChar(trimSpace(line), f.ch)) === '') fence = '';
      pos = next;
      continue;
    }
    if (fence === '') scanLine(text, pos, end, out);
    pos = next;
  }
  return out;
}

function trimLeftChar(s: string, ch: string): string {
  let i = 0;
  while (i < s.length && s[i] === ch) i++;
  return s.slice(i);
}

function fenceOpen(line: string): { ch: string; n: number } | null {
  let i = 0;
  while (i < line.length && i < 3 && line[i] === ' ') i++;
  if (i >= line.length || (line[i] !== '`' && line[i] !== '~')) return null;
  const ch = line[i];
  let n = 0;
  while (i + n < line.length && line[i + n] === ch) n++;
  if (n < 3) return null;
  if (ch === '`' && line.slice(i + n).includes('`')) return null;
  return { ch, n };
}

function scanLine(t: string, start: number, end: number, out: LinkRef[]): void {
  for (let i = start; i < end; i++) {
    const c = t[i];
    if (c === '\\') {
      i++;
    } else if (c === '`') {
      let n = 0;
      while (i + n < end && t[i + n] === '`') n++;
      let j = i + n;
      let closed = -1;
      while (j < end) {
        if (t[j] !== '`') {
          j++;
          continue;
        }
        let m = 0;
        while (j + m < end && t[j + m] === '`') m++;
        if (m === n) {
          closed = j + m;
          break;
        }
        j += m;
      }
      i = closed < 0 ? i + n - 1 : closed - 1;
    } else if (c === '[') {
      const embed = i > start && t[i - 1] === '!' && !(i - 1 > start && t[i - 2] === '\\');
      const s = embed ? i - 1 : i;
      if (i + 1 < end && t[i + 1] === '[') {
        const l = parseWiki(t, s, i, end, embed);
        if (l) {
          out.push(l);
          i = l.end - 1;
        }
        continue;
      }
      const l = parseMDLink(t, s, i, end, embed);
      if (l) {
        out.push(l);
        i = l.end - 1;
      }
    }
  }
}

const lenTrimLeft = (s: string) => s.length - s.replace(/^[ \t]+/, '').length;
const lenTrimRight = (s: string) => s.length - s.replace(/[ \t]+$/, '').length;

function parseWiki(t: string, s: number, i: number, end: number, embed: boolean): LinkRef | null {
  const inS = i + 2;
  const close = t.slice(inS, end).indexOf(']]');
  if (close < 0) return null;
  const inE = inS + close;
  const inner = t.slice(inS, inE);
  if (inner.includes('[[') || trimSpace(inner) === '') return null;
  const l = blank();
  l.start = s;
  l.end = inE + 2;
  l.wiki = true;
  l.embed = embed;
  let tp = inner;
  const b = inner.indexOf('|');
  if (b >= 0) {
    tp = inner.slice(0, b);
    l.alias = inner.slice(b + 1);
    l.hasAlias = true;
    if (tp.endsWith('\\')) {
      // `[[x\|alias]]`: the table's escape, not the target's.
      tp = tp.slice(0, -1);
      l.cell = true;
    }
  }
  let tEnd = tp.length;
  const h = tp.indexOf('#');
  if (h >= 0) {
    l.frag = trimSpace(tp.slice(h + 1));
    l.hasFrag = true;
    tEnd = h;
  }
  const raw = tp.slice(0, tEnd);
  let lead = lenTrimLeft(raw);
  let trail = lenTrimRight(raw);
  if (lead === raw.length) {
    lead = 0;
    trail = 0;
  }
  l.targetStart = inS + lead;
  l.targetEnd = inS + tEnd - trail;
  l.target = t.slice(l.targetStart, l.targetEnd);
  if (l.target === '' && !l.hasFrag) return null;
  return l;
}

function parseMDLink(t: string, s: number, i: number, end: number, embed: boolean): LinkRef | null {
  let depth = 0;
  let j = i;
  for (; j < end; j++) {
    const c = t[j];
    if (c === '\\') {
      j++;
      continue;
    }
    if (c === '[') depth++;
    else if (c === ']') depth--;
    if (depth === 0) break;
  }
  if (j >= end || t[j] !== ']' || j + 1 >= end || t[j + 1] !== '(') return null;
  const label = t.slice(i + 1, j);
  let k = j + 2;
  while (k < end && (t[k] === ' ' || t[k] === '\t')) k++;
  const ds = k;
  let angle = false;
  if (k < end && t[k] === '<') {
    angle = true;
    k++;
    for (; k < end; k++) {
      if (t[k] === '\\') {
        k++;
        continue;
      }
      if (t[k] === '<') return null;
      if (t[k] === '>') break;
    }
    if (k >= end) return null;
    k++;
  } else {
    let par = 0;
    for (; k < end; k++) {
      const c = t[k];
      if (c === '\\') {
        k++;
        continue;
      }
      if (c === ' ' || c === '\t' || c.charCodeAt(0) < 0x20) break;
      if (c === '(') par++;
      if (c === ')') {
        if (par === 0) break;
        par--;
      }
    }
    if (par !== 0) return null;
  }
  const de = k;
  while (k < end && (t[k] === ' ' || t[k] === '\t')) k++;
  if (k < end && (t[k] === '"' || t[k] === "'" || t[k] === '(') && k > de) {
    const q = t[k] === '(' ? ')' : t[k];
    k++;
    for (; k < end && t[k] !== q; k++) if (t[k] === '\\') k++;
    if (k >= end) return null;
    k++;
    while (k < end && (t[k] === ' ' || t[k] === '\t')) k++;
  }
  if (k >= end || t[k] !== ')') return null;
  if (ds === de) return null;
  const l = blank();
  Object.assign(l, { start: s, end: k + 1, embed, label, dest: t.slice(ds, de), destStart: ds, destEnd: de, angle });
  return l;
}

/** 1-based line and 1-based UTF-16 column of offset i. */
function lineCol(t: string, i: number): [number, number] {
  const before = t.slice(0, i);
  const line = before.split('\n').length;
  const ls = before.lastIndexOf('\n') + 1;
  return [line, i - ls + 1];
}

export function mdDestParts(dest: string): { p: string; frag: string; hasFrag: boolean } {
  let d = dest;
  if (d.startsWith('<') && d.endsWith('>')) d = d.slice(1, -1);
  const h = d.indexOf('#');
  return h >= 0 ? { p: d.slice(0, h), frag: d.slice(h + 1), hasFrag: true } : { p: d, frag: '', hasFrag: false };
}

const SCHEME_RE = /^[A-Za-z][A-Za-z0-9+.-]*:/;

export function isInternalDest(dest: string): boolean {
  const p = trimSpace(unescapeMD(mdDestParts(dest).p));
  return p !== '' && !p.startsWith('//') && !SCHEME_RE.test(p) && !p.startsWith('?');
}

/** Percent-decode once (Go decodePercent): [decoded, changed]. */
function decodePercent(s: string): [string, boolean] {
  const d = decodeTarget(s);
  return [d, d !== s];
}

// ---- shared helpers --------------------------------------------------------------

export function linkFiles(inp: Inp): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of inp.paths) {
    if (!seen.has(p)) {
      seen.add(p);
      out.push(p);
    }
  }
  const extra: string[] = [];
  for (const p of Object.keys(inp.notes)) {
    if (!seen.has(p)) {
      seen.add(p);
      extra.push(p);
    }
  }
  extra.sort(cmp);
  return out.concat(extra);
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function bodyStart(text: string, ctx: PlanCtx): number {
  if (!ctx.inline()) return 0;
  const b = findFrontmatter(text);
  return b.ok ? b.end : 0;
}

function noteTitle(inp: Inp, p: string, ctx: PlanCtx): string {
  const n = Object.prototype.hasOwnProperty.call(inp.notes, p) ? inp.notes[p] : null;
  if (n) {
    const meta = ctx.inline() ? readFrontmatter(n.text) : n.meta;
    const t = meta?.title;
    if (typeof t === 'string' && trimSpace(t) !== '') return oneLine(t);
  }
  return linkStem(p);
}

const isMarkdownNote = (p: string): boolean => p.toLowerCase().endsWith('.md');

function diffEdit(text: string, from: number, to: number, repl: string): Edit | null {
  return diffRange(text.slice(from, to), repl, from);
}

// ---- links.convert ---------------------------------------------------------------

interface Target {
  line?: number;
  col?: number;
  text?: string;
}

export interface SkippedLink {
  note: string;
  line: number;
  text: string;
  reason: 'missing' | 'ambiguous' | 'unsupported';
}

function decodeTargets(raw: unknown): Target[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw errf(ErrInvalidArgs, 'targets must be an array');
  return raw.map((t) => {
    if (!t || typeof t !== 'object') throw errf(ErrInvalidArgs, 'a target is {line, col} or {text}');
    const o = t as Record<string, unknown>;
    const out: Target = {};
    if (o.text != null) {
      if (typeof o.text !== 'string') throw errf(ErrInvalidArgs, 'target text must be a string');
      out.text = o.text;
    }
    if (o.line != null || o.col != null) {
      if (!Number.isInteger(o.line) || !Number.isInteger(o.col)) throw errf(ErrInvalidArgs, 'target line/col must be integers');
      out.line = o.line as number;
      out.col = o.col as number;
    }
    return out;
  });
}

function targetMatches(text: string, l: LinkRef, ts: Target[]): boolean {
  const src = text.slice(l.start, l.end);
  const [line, col] = lineCol(text, l.start);
  const endCol = col + src.length;
  for (const t of ts) {
    if (t.text != null && t.text === src) return true;
    if (t.line != null && t.col != null && t.line === line && t.col >= col && t.col < endCol) return true;
  }
  return false;
}

export function planLinksConvert(inp: Inp, raw: unknown, ctx: PlanCtx): { steps: RawStep[]; result: unknown } {
  const a = argsObj(raw, ['to', 'scope', 'note', 'targets', 'include_embeds']);
  const str = (k: string): string => {
    const v = a[k];
    if (v == null) return '';
    if (typeof v !== 'string') throw errf(ErrInvalidArgs, `${k} must be a string`);
    return v;
  };
  let to = str('to');
  const scope = str('scope');
  const noteArg = str('note');
  const targets = decodeTargets(a.targets);
  if (a.include_embeds != null && typeof a.include_embeds !== 'boolean') throw errf(ErrInvalidArgs, 'include_embeds must be a boolean');
  const includeEmbeds = a.include_embeds === true;
  if (to === '') to = LinkStyleMarkdown;
  if (to !== LinkStyleMarkdown && to !== LinkStyleWiki) throw errf(ErrInvalidArgs, 'to must be markdown or wiki');
  let notes: string[];
  if (scope === 'note') {
    if (noteArg === '') throw errf(ErrInvalidArgs, 'scope note needs note');
    if (!Object.prototype.hasOwnProperty.call(inp.notes, noteArg)) throw errf(ErrNotFound, `note "${noteArg}" not found`);
    notes = [noteArg];
  } else if (scope === 'book') {
    if (noteArg !== '') throw errf(ErrInvalidArgs, 'scope book takes no note');
    notes = Object.keys(inp.notes).filter(isMarkdownNote).sort(cmp);
  } else throw errf(ErrInvalidArgs, 'scope must be note or book');
  for (const tg of targets) if (tg.text == null && (tg.line == null || tg.col == null)) throw errf(ErrInvalidArgs, 'a target is {line, col} or {text}');

  const ix = new LinkIndex(linkFiles(inp));
  const steps: RawStep[] = [];
  let converted = 0;
  let changed = 0;
  const skipped: SkippedLink[] = [];
  for (const np of notes) {
    const n = inp.notes[np];
    if (!isMarkdownNote(np)) throw errf(ErrWrongKind, `${np} is not a markdown note`);
    const text = n.text;
    const es: Edit[] = [];
    for (const l of scanLinks(text, bodyStart(text, ctx))) {
      if (targets.length > 0 && !targetMatches(text, l, targets)) continue;
      const src = text.slice(l.start, l.end);
      const skip = (reason: SkippedLink['reason']) => skipped.push({ note: np, line: lineCol(text, l.start)[0], text: src, reason });
      if (to === LinkStyleMarkdown) {
        if (!l.wiki || l.target === '') continue;
        if (l.embed && !includeEmbeds) continue;
        const r = ix.resolve(np, l.target);
        if (!r) {
          skip('missing');
          continue;
        }
        if (r.ambiguous) {
          skip('ambiguous');
          continue;
        }
        if (l.embed) {
          const full = ix.fullWikiTarget(np, r.path);
          if (full == null) {
            skip('unsupported');
            continue;
          }
          const e = diffEdit(text, l.targetStart, l.targetEnd, full);
          if (e) {
            es.push(e);
            converted++;
          }
          continue;
        }
        let label = trimSpace(l.alias);
        if (label === '' && l.hasFrag) {
          label = l.frag;
          if (label.startsWith('^')) label = '';
          else {
            const h = label.lastIndexOf('#');
            if (h >= 0) label = trimSpace(label.slice(h + 1));
          }
        }
        if (label === '') label = noteTitle(inp, r.path, ctx);
        const e = diffEdit(text, l.start, l.end, markdownLink(np, r.path, label, l.frag, l.hasFrag));
        if (e) {
          es.push(e);
          converted++;
        }
        continue;
      }
      if (l.wiki || l.embed || !isInternalDest(l.dest)) continue;
      const tp = ix.resolveMarkdown(np, l.dest);
      if (tp == null) {
        skip('missing');
        continue;
      }
      const parts = mdDestParts(l.dest);
      let frag = unescapeMD(parts.frag);
      const [d, ch] = decodePercent(frag);
      if (ch) frag = d;
      const repl = ix.wikiLink(np, tp, unescapeMD(l.label), frag, parts.hasFrag);
      if (repl == null || (parts.hasFrag && /[|[\]\r\n]/.test(frag))) {
        skip('unsupported');
        continue;
      }
      const e = diffEdit(text, l.start, l.end, repl);
      if (e) {
        es.push(e);
        converted++;
      }
    }
    if (es.length > 0) {
      changed++;
      steps.push({ note: np, text, edits: es });
    }
  }
  return { steps, result: { converted, skipped, notes_changed: changed } };
}

// ---- note.move -------------------------------------------------------------------

const reBadPath = /(^|\/)\.\.?(\/|$)|^\/|\\/;

function cleanMovePath(p: string): string {
  p = trimSpace(p);
  if (p === '' || reBadPath.test(p) || p.includes('\x00')) throw errf(ErrInvalidArgs, `invalid path "${p}"`);
  return p;
}

/** One state of the book a note's links are read against: its paths, and
 *  where each of them ends up. The first view that resolves a link wins. */
export interface MoveView {
  ix: LinkIndex;
  /** A path of the book now → its path in this view. */
  was: (p: string) => string;
  mapPath: (p: string) => string;
}

/** The frontmatter half of a move for one note (refpaths.ts). */
export type MoveRefs = (np: string, newPath: string, moved: string, views: readonly MoveView[], mapPath: (p: string) => string) => { edits: Edit[]; meta?: RawStep['meta']; cur?: RawStep['cur']; refs: number } | null;

export function planNoteMove(inp: Inp, raw: unknown, ctx: PlanCtx, kindOfPath: (p: string, text: string) => string, refsOf?: MoveRefs): { steps: RawStep[]; result: unknown } {
  const a = argsObj(raw, ['path', 'to', 'relink']);
  for (const k of ['path', 'to']) if (typeof a[k] !== 'string') throw errf(ErrInvalidArgs, `${k} must be a string`);
  // null, "" and unknown values are refused, never the default.
  if (a.relink !== undefined && a.relink !== 'all' && a.relink !== 'own') throw errf(ErrInvalidArgs, 'relink must be all or own');
  const own = a.relink === 'own';
  const has = (p: string) => Object.prototype.hasOwnProperty.call(inp.notes, p);
  let from = cleanMovePath(a.path as string);
  let ok = has(from);
  if (!ok && pathExt(from) === '') {
    from += '.md';
    ok = has(from);
  }
  if (!ok) throw errf(ErrNotFound, `note "${a.path as string}" not found`);
  const ext = pathExt(from);
  let to = trimSpace(a.to as string);
  if (to.endsWith('/')) to += pathBase(from);
  to = cleanMovePath(to);
  const te = pathExt(to).toLowerCase();
  if (te !== ext.toLowerCase()) {
    if (te === '.md' || te === '.canvas') throw errf(ErrInvalidArgs, `a move cannot change the note kind (keep ${ext})`);
    to += ext;
  }
  if (to === from) throw errf(ErrInvalidArgs, `the note is already at ${to}`);
  if (has(to) || inp.paths.includes(to)) throw errf(ErrConflict, `${to} exists`);
  const files = linkFiles(inp);
  const mapPath = (p: string) => (p === from ? to : p);
  const newIx = new LinkIndex(files.map(mapPath));
  const same = (p: string) => p;
  const views: MoveView[] = [{ ix: new LinkIndex(files), was: same, mapPath }];

  // Notes that moved earlier in the request with relink own: the links
  // between them and this one still name the paths before the request.
  const before = new Map<string, string>(); // path now → before the request
  for (const p of ctx.moved.length ? files : []) {
    let o = p;
    for (let k = ctx.moved.length - 1; k >= 0; k--) if (o === ctx.moved[k].to) o = ctx.moved[k].from;
    if (o !== p) before.set(p, o);
  }
  let ownViews = views;
  const ownNodes = new Map([[from, to]]); // canvas file nodes of the moved note
  if (before.size && !before.has(from)) {
    // Its text was written before the request: read it against that first.
    const now = new Map([...before].map(([p, o]) => [o, p]));
    for (const [o, p] of now) if (o !== from) ownNodes.set(o, p);
    const was = (p: string) => before.get(p) ?? p;
    ownViews = [{ ix: new LinkIndex(files.map(was)), was, mapPath: (p) => mapPath(now.get(p) ?? p) }, ...views];
  }

  const notes = Object.keys(inp.notes).sort((x, y) => {
    if ((x === from) !== (y === from)) return x === from ? -1 : 1;
    return cmp(x, y);
  });
  const steps: RawStep[] = [];
  const rewritten: Array<{ note: string; count: number }> = [];
  const left: Array<{ note: string; count: number }> = [];
  for (const np of notes) {
    const n = inp.notes[np];
    const [vs, nodes] = np === from ? [ownViews, ownNodes] : [views, new Map([[from, to]])];
    let es: Edit[] = [];
    let lost = 0;
    let refs: ReturnType<MoveRefs> = null;
    if (np.toLowerCase().endsWith('.canvas')) es = canvasFileRewrites(n.text, nodes);
    else if (isMarkdownNote(np)) {
      ({ es, lost } = moveRewrites(n.text, bodyStart(n.text, ctx), np, mapPath(np), from, vs, newIx));
      refs = refsOf?.(np, mapPath(np), from, vs, mapPath) ?? null;
      if (refs) es = [...refs.edits, ...es];
    }
    const c = es.length + (refs?.refs ?? 0);
    if (own && np !== from && !before.has(np)) {
      if (c + lost > 0) left.push({ note: np, count: c + lost });
      continue;
    }
    if (lost > 0) left.push({ note: mapPath(np), count: lost });
    const meta = refs?.meta ? { meta: refs.meta, cur: refs.cur } : {};
    if (np === from) steps.push({ note: from, moveTo: to, kind: kindOfPath(from, n.text), text: n.text, edits: es, ...meta });
    else if (c > 0) steps.push({ note: np, text: n.text, edits: es, ...meta });
    if (c > 0) rewritten.push({ note: mapPath(np), count: c });
  }
  return { steps, result: { from, to, rewritten, ...(own || left.length ? { left } : {}) } };
}

/** `lost`: the note transclusions that nothing can write to the new path. */
function moveRewrites(text: string, start: number, oldPath: string, newPath: string, moved: string, views: readonly MoveView[], newIx: LinkIndex): { es: Edit[]; lost: number } {
  const es: Edit[] = [];
  let lost = 0;
  /** Where a link pointed, in the first view that knows, and points after. */
  const find = (path: (ix: LinkIndex) => string | null | undefined): { before: string; want: string } | null => {
    for (const v of views) {
      const before = path(v.ix);
      if (before != null) return { before, want: v.mapPath(before) };
    }
    return null;
  };
  for (const l of scanLinks(text, start)) {
    if (l.wiki) {
      if (l.target === '') continue;
      const want = find((ix) => ix.resolve(oldPath, l.target)?.path)?.want;
      if (want == null) continue;
      const after = newIx.resolve(newPath, l.target);
      if (after && after.path === want) continue;
      let t = l.embed ? newIx.fullWikiTarget(newPath, want) : newIx.shortestWikiTarget(newPath, want);
      const md = t == null ? wikiAsMarkdown(l, newPath, want) : null;
      t ??= md ?? newIx.safeWikiSuffix(newPath, want);
      if (t == null) {
        lost++;
        continue;
      }
      const e = md == null ? diffEdit(text, l.targetStart, l.targetEnd, t) : diffEdit(text, l.start, l.end, t);
      if (e) es.push(e);
      continue;
    }
    if (!isInternalDest(l.dest)) continue;
    const hit = find((ix) => ix.resolveMarkdown(oldPath, l.dest));
    if (!hit) continue;
    // Between two notes that stay: only when the moved one took the name it reads.
    if (oldPath !== moved && hit.before !== moved && newIx.resolveMarkdown(oldPath, l.dest) === hit.want) continue;
    const want = hit.want;
    const { p, frag: rawFrag, hasFrag } = mdDestParts(l.dest);
    const np = trimSpace(unescapeMD(p)).startsWith('/') ? '/' + want : relLinkPath(newPath, want);
    const [, encoded] = decodePercent(unescapeMD(p));
    let d: string;
    if (l.angle) {
      d = escapeDestPath(np, encoded) + (hasFrag ? '#' + rawFrag : '');
      d = '<' + escAngle(d) + '>';
    } else if (encoded) {
      d = notScheme(encodeDestPath(np)) + (hasFrag ? '#' + rawFrag : '');
    } else {
      d = wrapDest(escapeDestPath(np) + (hasFrag ? '#' + rawFrag : ''));
    }
    const e = diffEdit(text, l.destStart, l.destEnd, d);
    if (e) es.push(e);
  }
  return { es, lost };
}

/** The files an `![](…)` embeds like `![[…]]` does (SPEC-LFM §3.7). */
const MEDIA_RE = /\.(png|jpe?g|gif|webp|svg|avif|bmp|heic|heif|tiff|mp4|webm|mov|m4v|ogv|mp3|wav|ogg|m4a|flac|pdf)$/i;
const SIZE_RE = /^[0-9]+%?(x[0-9]+%?)?$/;
const ALIGN_RE = /^(left|center|right)$/i;

/** An embed's fields after the target (SPEC-LFM §3.14): the alias, and its
 *  size and alignment as written. */
function embedFields(rest: string): { alias: string; params: string[] } {
  const fs: string[] = [];
  // `\|` does not separate.
  for (const f of rest.split('|')) {
    if (fs.at(-1)?.endsWith('\\')) fs[fs.length - 1] += '|' + f;
    else fs.push(f);
  }
  let k = fs.length;
  let size = false;
  let align = false;
  for (; k > 0; k--) {
    const f = fs[k - 1].replace(/^[ \t]+|[ \t]+$/g, '');
    if (!size && SIZE_RE.test(f)) size = true;
    else if (!align && ALIGN_RE.test(f)) align = true;
    else break;
  }
  return { alias: trimSpace(fs.slice(0, k).join('|')), params: fs.slice(k) };
}

/** A wikilink or a media embed as a markdown link or image to `target`, with
 *  the text it shows (the alias, else the target as written) and an embed's
 *  size and alignment. null: a note transclusion, which markdown lacks. */
function wikiAsMarkdown(l: LinkRef, from: string, target: string): string | null {
  if (l.embed && !MEDIA_RE.test(target)) return null;
  // In a table cell every `\|` is a plain `|` to the link.
  const rest = l.cell ? l.alias.replaceAll('\\|', '|') : l.alias;
  const { alias, params } = l.embed && l.hasAlias ? embedFields(rest) : { alias: trimSpace(rest), params: [] };
  // `\|` is a literal `|`: an image needs it escaped (a plain one would start
  // a size), a link's label does not.
  const text = (alias || l.target).split('\\|').map(markdownLabel).join(l.embed ? '\\|' : '|');
  let label = [text, ...params].join('|');
  if (l.cell) label = label.replaceAll('|', '\\|');
  return (l.embed ? '!' : '') + '[' + label + '](' + markdownDest(from, target, l.frag, l.hasFrag) + ')';
}

/** Percent-encodes a path's UTF-8 bytes like Go's encodeDestPath. */
function encodeDestPath(p: string): string {
  const bytes = new TextEncoder().encode(p);
  let out = '';
  for (const c of bytes) {
    if (c <= 0x20 || c >= 0x7f || '()%<>#?\\`|'.includes(String.fromCharCode(c))) out += '%' + c.toString(16).toUpperCase().padStart(2, '0');
    else out += String.fromCharCode(c);
  }
  return out;
}

/** Points a canvas's file nodes at the moved notes (old path → new). */
function canvasFileRewrites(text: string, nodes: ReadonlyMap<string, string>): Edit[] {
  const es: Edit[] = [];
  const ws = (c: string | undefined) => c === ' ' || c === '\t' || c === '\r' || c === '\n';
  for (let i = 0; ; ) {
    const k = text.indexOf('"file"', i);
    if (k < 0) break;
    let j = k + 6;
    while (j < text.length && ws(text[j])) j++;
    if (j >= text.length || text[j] !== ':') {
      i = k + 1;
      continue;
    }
    j++;
    while (j < text.length && ws(text[j])) j++;
    if (j >= text.length || text[j] !== '"') {
      i = j;
      continue;
    }
    let e = j + 1;
    while (e < text.length && text[e] !== '"') {
      if (text[e] === '\\') e++;
      e++;
    }
    if (e >= text.length) break;
    let s: unknown = null;
    try {
      s = JSON.parse(text.slice(j, e + 1));
    } catch {
      s = null;
    }
    const to = typeof s === 'string' ? nodes.get(s) : undefined;
    if (to) {
      const ed = diffEdit(text, j, e + 1, JSON.stringify(to));
      if (ed) es.push(ed);
    }
    i = e + 1;
  }
  return es;
}

/** Re-exported for the client (preview text etc.). */
export { linkTargetPath };

/** Rewrites the relative markdown links of a card body that moves from
 *  one board to another in a different folder, so they keep pointing at
 *  the same files (wikilinks and external links are left as they are).
 *  Used by sprint.plan, sprint.close and issue.set sprint (go relinkBody). */
export function relinkBody(ix: LinkIndex, body: string, from: string, to: string): string {
  if (dirOf(from) === dirOf(to)) return body;
  const ls = scanLinks(body, 0);
  for (let k = ls.length - 1; k >= 0; k--) {
    const l = ls[k];
    if (l.wiki || !isInternalDest(l.dest)) continue;
    const target = ix.resolveMarkdown(from, l.dest);
    if (target == null) continue;
    const { frag, hasFrag } = mdDestParts(l.dest);
    body = body.slice(0, l.destStart) + markdownDest(to, target, frag, hasFrag) + body.slice(l.destEnd);
  }
  return body;
}
