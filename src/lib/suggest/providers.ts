// Editor suggestion providers (SPEC-PARTE2 §13). Each provider is a
// pure function of the text around the cursor (one line), a couple of
// structural flags computed by the editor glue, and the book index.
// It returns the span its items replace and the items; the glue turns
// an accepted item into ONE minimal ranged edit (accept.ts).
//
// The plain `[[query` and `[label](query` note pickers stay in
// link-helper.ts (they rewrite to the canonical markdown link).

import type { NoteSummary } from '../types.ts';
import { fuzzyScore } from '../links.ts';
import { findNoteByWiki } from '../link-open.ts';
import { baseName, dirOf, normalizePath } from '../notetree.ts';
import { pathKind } from './scan.ts';
import { slug } from '@lumi/lfm/fragment';
import type { Counted } from './book-index.ts';
import { matchSnippets, expandSnippet, REOPEN } from './snippets.ts';
import { closerAt } from './closers.ts';
import { attachmentLink, markdownNoteLink, wikiPathName, type LinkFormat } from '../link-format.ts';
import { wordPrefix, wordItems, type WordTable } from './words.ts';
import { fmt, plural } from '../i18n/core.svelte.ts';
import te from '../i18n/catalog/editor.ts';
import tc from '../i18n/catalog/common.ts';

export type SuggestKind = 'note' | 'heading' | 'block' | 'media' | 'tag' | 'callout' | 'lang' | 'key' | 'snippet' | 'closer' | 'word';

/** Kinds only Tab / Ctrl-y accept; Enter makes the new line (prose safety). */
export const SOFT_KINDS: ReadonlySet<string> = new Set(['closer', 'word']);

export interface SuggestItem {
  label: string;
  detail?: string;
  kind: SuggestKind;
  /** Text that replaces the result's `from…to`. */
  insert: string;
  /** Caret after accepting, as an offset into `insert` (default: its end). */
  caret?: number;
  /** Stable id (snippet keyword, closer marker, word). */
  id?: string;
  /** Reopen the popup after accepting (`/wikilink` hands over to `[[`). */
  reopen?: boolean;
  /** Also replace this many characters before the result's `from` and
   *  after its `to` (a `[[nota#título` rewritten to a markdown link). */
  extend?: { before: number; after: number };
}

export interface SuggestResult {
  /** Absolute document offsets of the replaced span. */
  from: number;
  to: number;
  items: SuggestItem[];
  /** Popup section header (callout fold hint). */
  section?: string;
  /** The items need this note's facts first (glue fetches, re-runs). */
  needs?: string;
  /** Soft results (words, closers): where the word / opener starts, so
   *  Esc can keep them closed until the caret leaves it. */
  anchor?: number;
}

/** Suggestions v2 providers (per-device sub-toggles). */
export interface ProviderFlags {
  snippets: boolean;
  closers: boolean;
  words: boolean;
}
export const ALL_PROVIDERS: ProviderFlags = Object.freeze({ snippets: true, closers: true, words: true });

export interface SuggestInput {
  /** Line text before / after the cursor. */
  before: string;
  after: string;
  /** Cursor offset in the document. */
  pos: number;
  /** Cursor in fenced code (not its opening line) or a code span. */
  inCode: boolean;
  /** This line closes a fence (no language there). */
  closingFence: boolean;
  /** Inside the leading frontmatter: the block's lines above the
   *  cursor line (after the opening `---`); null outside. */
  fmAbove: string[] | null;
  /** Ctrl-Space / ⌘K: empty queries also list. */
  explicit: boolean;
  /** v2 providers on (default all). */
  providers?: ProviderFlags;
  /** Local clock for date / time snippets (default: now). */
  now?: Date;
}

export interface LangInfo {
  /** Inserted info-string token (lowercase). */
  token: string;
  /** Display name. */
  name: string;
  /** Names matched by the query. */
  ids: readonly string[];
}

export interface IndexView {
  notes(): readonly NoteSummary[];
  selfID(): string | null;
  tags(): readonly Counted[];
  fmKeys(): readonly Counted[];
  media(): readonly string[];
  /** Facts of a note, null when not indexed yet. */
  headings(noteID: string): readonly string[] | null;
  blocks(noteID: string): readonly string[] | null;
  languages(): readonly LangInfo[];
  /** The book's words (null: none indexed yet). */
  words?(): WordTable | null;
  /** "Formato dos links" (default markdown, links contract §2). */
  linkFormat?(): LinkFormat;
}

export const MAX_ITEMS = 40;

// ---- ranking -------------------------------------------------------------------

/** Ranked by fuzzy score. `contiguous`: the query must appear as typed
 *  (tags, keys: Enter accepts, so a loose subsequence match like
 *  `pro` → `personal` would turn a new tag into a wrong one). */
function rank<T>(items: readonly T[], query: string, keys: (t: T) => readonly string[], contiguous = false, limit = MAX_ITEMS): T[] {
  if (!query) return items.slice(0, limit);
  const lq = query.toLowerCase();
  const scored: Array<{ t: T; s: number; i: number }> = [];
  items.forEach((t, i) => {
    let best: number | null = null;
    for (const k of keys(t)) {
      if (contiguous && !k.toLowerCase().includes(lq)) continue;
      const s = fuzzyScore(query, k);
      if (s != null && (best == null || s > best)) best = s;
    }
    if (best != null) scored.push({ t, s: best, i });
  });
  // Stable on the incoming order (counts / recency) for equal scores.
  scored.sort((a, b) => b.s - a.s || a.i - b.i);
  return scored.slice(0, limit).map((x) => x.t);
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// ---- wikilink heading / block / embed --------------------------------------------

const WIKI_HEADING = /\[\[([^\][|#\n]*)#(\^?)([^\][|#\n]*)$/;
const WIKI_EMBED = /!\[\[([^\][|#\n]{0,120})$/;

function closeWiki(after: string): string {
  return after.startsWith(']]') || after.startsWith('|') ? '' : ']]';
}

function wikiHeading(inp: SuggestInput, idx: IndexView): SuggestResult | null {
  const m = WIKI_HEADING.exec(inp.before);
  if (!m) return null;
  const [, target, caret, q] = m;
  const notes = idx.notes();
  const self = notes.find((n) => n.id === idx.selfID()) ?? null;
  const note = target.trim() ? findNoteByWiki(notes, target, self?.path ?? '') : self;
  if (!note) return null;
  const from = inp.pos - q.length;
  const list = caret ? idx.blocks(note.id) : idx.headings(note.id);
  if (list == null) return { from, to: inp.pos, items: [], needs: note.id };
  const close = closeWiki(inp.after);
  const uniq = [...new Set(list)];
  // Markdown mode (links contract §2): a plain `[[nota#título` (not an
  // embed, no alias after) becomes `[Título](<nota.md#Título>)`.
  const embed = inp.before.length > m[0].length && inp.before[inp.before.length - m[0].length - 1] === '!';
  const md = (idx.linkFormat?.() ?? 'markdown') === 'markdown' && !embed && !inp.after.startsWith('|');
  const extend = md ? { before: m[0].length - q.length, after: inp.after.startsWith(']]') ? 2 : 0 } : undefined;
  const asLink = (frag: string): SuggestItem['insert'] => markdownNoteLink(self?.path ?? '', { path: note.path || note.id + '.md', title: note.title }, { fragment: frag });
  // Headings also match by slug (`![[plano#titulo-x`, SPEC-PARTE2 §14).
  const items = rank(uniq, q, (h) => (caret ? [h] : [h, slug(h), fold(slug(h))])).map<SuggestItem>((h) => {
    const text = caret ? h : h.replace(/[[\]|#^]/g, ' ').trim();
    const label = caret ? '^' + h : h;
    const kind = caret ? 'block' : 'heading';
    return md ? { label, kind, insert: asLink(caret ? '^' + h : text), extend } : { label, kind, insert: text + close };
  });
  return items.length ? { from, to: inp.pos, items } : null;
}

/** How a `![[…]]` names a note: its file name when unique, else the
 *  path (both without `.md`). */
export function wikiName(note: NoteSummary, notes: readonly NoteSummary[]): string {
  const path = normalizePath(note.path || note.id + '.md').replace(/\.md$/i, '');
  const base = baseName(path).toLowerCase();
  let dup = 0;
  for (const n of notes) if (baseName(normalizePath(n.path || n.id + '.md').replace(/\.md$/i, '')).toLowerCase() === base) dup++;
  return dup > 1 ? path : baseName(path);
}

function byRecent(notes: readonly NoteSummary[]): NoteSummary[] {
  return [...notes].sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''));
}

function wikiEmbed(inp: SuggestInput, idx: IndexView): SuggestResult | null {
  const m = WIKI_EMBED.exec(inp.before);
  if (!m) return null;
  const q = m[1];
  const notes = idx.notes();
  const self = idx.selfID();
  // The caret may be inside an embed already there: the rest of its name
  // goes, its heading, size or alignment stays.
  const rest = /^([^\][|#\n]*)(\]\]|[|#][^\][\n]*\]\])/.exec(inp.after);
  const tail = rest?.[1].length ?? 0;
  const close = rest || inp.after.startsWith('|') ? '' : ']]';
  const extend = tail ? { before: 0, after: tail } : undefined;
  // A file is written as a markdown image over the whole `![[…` (LUMI-337),
  // unless there are such fields: then only its name changes.
  const whole = !rest || rest[2] === ']]';
  const from = notes.find((n) => n.id === self)?.path ?? null;
  type Cand = { label: string; detail: string; kind: SuggestKind; insert: string; extend?: SuggestItem['extend']; keys: string[] };
  const cands: Cand[] = [];
  for (const n of byRecent(notes)) {
    if (n.id === self || n.kind === 'canvas') continue;
    const path = normalizePath(n.path || n.id + '.md');
    const title = n.title?.trim() || baseName(path).replace(/\.md$/i, '');
    // Transclusions always name the full path (links contract §2).
    cands.push({ label: title, detail: dirOf(path) ? dirOf(path) + '/' : '/', kind: 'note', insert: wikiPathName(path) + close, extend, keys: [title, path] });
  }
  for (const p of idx.media()) {
    cands.push({ label: baseName(p), detail: pathKind(p) ?? '', kind: 'media', ...(whole ? { insert: attachmentLink(from, p), extend: { before: m[0].length - q.length, after: rest ? tail + 2 : 0 } } : { insert: p, extend }), keys: [baseName(p), p] });
  }
  const items = rank(cands, q, (c) => c.keys).map(({ keys: _, ...item }) => item);
  return items.length ? { from: inp.pos - q.length, to: inp.pos, items } : null;
}

// ---- tags ----------------------------------------------------------------------

const TAG_TRIGGER = /(^|[\s(])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)$/u;

function tagItems(q: string, idx: IndexView): SuggestItem[] {
  return rank(idx.tags(), q, (t) => [t.name], true).map((t) => ({
    label: '#' + t.name,
    detail: plural(tc.count.notes, t.count),
    kind: 'tag',
    insert: t.name,
  }));
}

function tags(inp: SuggestInput, idx: IndexView): SuggestResult | null {
  if (inp.inCode || inp.fmAbove) return null;
  const m = TAG_TRIGGER.exec(inp.before);
  if (!m) return null;
  const q = m[2];
  const hashAt = inp.before.length - q.length - 1;
  // `[x](#anchor` is a link destination, not a tag.
  if (m[1] === '(' && inp.before.slice(0, hashAt).endsWith('](')) return null;
  if (/^\d+$/.test(q) && !inp.explicit) return null;
  const items = tagItems(q, idx);
  return items.length ? { from: inp.pos - q.length, to: inp.pos, items } : null;
}

// ---- callouts ------------------------------------------------------------------

export const CALLOUTS: ReadonlyArray<{ kind: string; label: string; aliases: readonly string[] }> = [
  { kind: 'note', get label() { return te.callout.note; }, aliases: [] },
  { kind: 'abstract', get label() { return te.callout.abstract; }, aliases: ['summary', 'tldr'] },
  { kind: 'info', get label() { return te.callout.info; }, aliases: [] },
  { kind: 'todo', get label() { return te.callout.todo; }, aliases: [] },
  { kind: 'tip', get label() { return te.callout.tip; }, aliases: ['hint', 'important'] },
  { kind: 'success', get label() { return te.callout.success; }, aliases: ['check', 'done'] },
  { kind: 'question', get label() { return te.callout.question; }, aliases: ['help', 'faq'] },
  { kind: 'warning', get label() { return te.callout.warning; }, aliases: ['caution', 'attention'] },
  { kind: 'danger', get label() { return te.callout.danger; }, aliases: ['fail', 'failure', 'missing', 'error', 'bug'] },
  { kind: 'example', get label() { return te.callout.example; }, aliases: [] },
  { kind: 'quote', get label() { return te.callout.quote; }, aliases: ['cite'] },
];

const CALLOUT_TRIGGER = /^\s*(?:>\s*)+\[!([A-Za-z][\w-]*)?$/;

function callouts(inp: SuggestInput): SuggestResult | null {
  if (inp.inCode || inp.fmAbove) return null;
  const m = CALLOUT_TRIGGER.exec(inp.before);
  if (!m) return null;
  const q = fold(m[1] ?? '');
  const to = inp.after.startsWith(']') ? inp.pos + 1 : inp.pos;
  const items = rank(CALLOUTS, q, (c) => [c.kind, fold(c.label), ...c.aliases]).map<SuggestItem>((c) => ({
    label: c.label,
    detail: c.kind,
    kind: 'callout',
    insert: c.kind + ']',
  }));
  return items.length ? { from: inp.pos - (m[1]?.length ?? 0), to, items, section: te.suggest.calloutSection } : null;
}

// ---- code fences ---------------------------------------------------------------

const FENCE_TRIGGER = /^\s{0,3}(?:`{3,}|~{3,})([\w+#.-]*)$/;
const SPECIAL: readonly LangInfo[] = [
  { token: 'mermaid', get name() { return te.suggest.mermaid; }, ids: ['mermaid', 'diagrama'] },
  { token: 'math', get name() { return te.suggest.math; }, ids: ['math', 'latex', 'tex', 'formula'] },
];

function fences(inp: SuggestInput, idx: IndexView): SuggestResult | null {
  if (inp.closingFence || inp.fmAbove) return null;
  const m = FENCE_TRIGGER.exec(inp.before);
  if (!m) return null;
  const q = m[1];
  if (!q && !inp.explicit) return null;
  const seen = new Set<string>();
  const all = [...SPECIAL, ...idx.languages()].filter((l) => !seen.has(l.token) && seen.add(l.token));
  const items = rank(all, q.toLowerCase(), (l) => [l.token, ...l.ids]).map<SuggestItem>((l) => ({
    label: l.token,
    detail: l.name,
    kind: 'lang',
    insert: l.token,
  }));
  return items.length ? { from: inp.pos - q.length, to: inp.pos, items } : null;
}

// ---- frontmatter ---------------------------------------------------------------

const FM_DEFAULT_KEYS = ['title', 'tags', 'aliases'];
const FM_KEY_TRIGGER = /^([A-Za-z_][\w-]*)$/;
const FM_LIST_ITEM = /^\s*-\s+([^\s,\]]*)$/;
const FM_INLINE_TAGS = /^tags?\s*:\s*\[(?:[^\]\n]*,\s*)?([^,\]\s]*)$/i;

/** The key a list item under the cursor belongs to. */
function listKeyOf(above: readonly string[]): string | null {
  for (let i = above.length - 1; i >= 0; i--) {
    const l = above[i];
    if (!l.trim() || /^\s*-\s/.test(l) || /^\s+/.test(l)) continue;
    const m = /^([A-Za-z_][\w-]*)\s*:\s*$/.exec(l);
    return m ? m[1].toLowerCase() : null;
  }
  return null;
}

function frontmatter(inp: SuggestInput, idx: IndexView): SuggestResult | null {
  const above = inp.fmAbove;
  if (!above) return null;
  const inline = FM_INLINE_TAGS.exec(inp.before);
  const item = inline ? null : FM_LIST_ITEM.exec(inp.before);
  if (inline || item) {
    const q = (inline ?? item)![1].replace(/^#/, '');
    if (item && listKeyOf(above) !== 'tags' && listKeyOf(above) !== 'tag') return null;
    if (!q && !inp.explicit) return null;
    const items = tagItems(q, idx).map((t) => ({ ...t, label: t.insert }));
    return items.length ? { from: inp.pos - q.length, to: inp.pos, items } : null;
  }
  const k = FM_KEY_TRIGGER.exec(inp.before);
  if (!k && !(inp.explicit && inp.before === '')) return null;
  const q = k?.[1] ?? '';
  const present = new Set(above.map((l) => /^([A-Za-z_][\w-]*)\s*:/.exec(l)?.[1]).filter(Boolean) as string[]);
  const counts = new Map<string, number>(FM_DEFAULT_KEYS.map((key) => [key, 0]));
  for (const c of idx.fmKeys()) counts.set(c.name, c.count);
  const keys = [...counts.entries()]
    .filter(([key]) => !present.has(key) && key !== q)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const colon = /^\s*:/.test(inp.after) ? '' : ': ';
  const items = rank(keys, q, ([key]) => [key], true).map<SuggestItem>(([key, n]) => ({
    label: key,
    detail: n ? plural(tc.count.notes, n) : undefined,
    kind: 'key',
    insert: key + colon,
  }));
  return items.length ? { from: inp.pos - q.length, to: inp.pos, items } : null;
}

// ---- suggestions v2: snippets, closers, words --------------------------------------

function lineStartOf(inp: SuggestInput): number {
  return inp.pos - inp.before.length;
}

export function snippets(inp: SuggestInput): SuggestResult | null {
  const m = matchSnippets(inp.before, inp.after);
  if (!m) return null;
  const now = inp.now ?? new Date();
  const base = lineStartOf(inp);
  const items = m.items.map<SuggestItem>((s) => {
    const { insert, caret } = expandSnippet(s, m, now);
    return { label: s.label, detail: '/' + s.keyword, kind: 'snippet', insert, caret, id: s.keyword, reopen: REOPEN.has(s.keyword) || undefined };
  });
  return { from: base + m.from, to: base + m.to, items };
}

export function closers(inp: SuggestInput): SuggestResult | null {
  const c = closerAt(inp.before, inp.after);
  if (!c) return null;
  const item: SuggestItem = { label: fmt(te.suggest.close, { marker: c.insert }), detail: c.detail, kind: 'closer', insert: c.insert, caret: c.caret, id: c.insert };
  return { from: inp.pos, to: inp.pos, items: [item], anchor: lineStartOf(inp) + c.at };
}

export function words(inp: SuggestInput, table: WordTable | null): SuggestResult | null {
  if (!table) return null;
  const m = wordPrefix(inp.before, inp.after);
  if (!m) return null;
  const items = wordItems(table, m.prefix).map<SuggestItem>((w) => ({
    label: w.word,
    detail: `${w.count}×`,
    kind: 'word',
    insert: w.insert,
    id: w.word,
  }));
  if (!items.length) return null;
  const from = lineStartOf(inp) + m.from;
  return { from, to: inp.pos, items, anchor: from };
}

const OPEN_WIKI = /\[\[[^\]\n]*$/;

/** The v2 chain: snippets, then closers, then words. */
export function suggestV2(inp: SuggestInput, table: WordTable | null): SuggestResult | null {
  if (inp.inCode || inp.fmAbove) return null;
  // An open `[[` belongs to the note picker (link-helper.ts).
  if (OPEN_WIKI.test(inp.before)) return null;
  const on = inp.providers ?? ALL_PROVIDERS;
  return (on.snippets ? snippets(inp) : null) ?? (on.closers ? closers(inp) : null) ?? (on.words ? words(inp, table) : null);
}

// ---- entry ---------------------------------------------------------------------

/** First provider that claims the cursor context wins. */
export function suggest(inp: SuggestInput, idx: IndexView): SuggestResult | null {
  if (inp.fmAbove) return frontmatter(inp, idx);
  if (inp.inCode) return null;
  return wikiHeading(inp, idx) ?? wikiEmbed(inp, idx) ?? callouts(inp) ?? fences(inp, idx) ?? tags(inp, idx) ?? suggestV2(inp, idx.words?.() ?? null);
}
