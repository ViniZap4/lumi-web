// Markdown rendering for the reader, the split preview and the
// read-only previews. marked → DOMPurify, one top-level block at a
// time.
//
// Block rendering serves two needs:
//   - scroll sync: every block carries the source line it starts at
//     (`data-line`) so the split preview can map editor lines to
//     rendered offsets;
//   - incremental re-render: a block's sanitised HTML is cached by its
//     source, so typing in one paragraph re-renders one paragraph.
//
// Sanitisation is conservative: HTML profile + an explicit forbid
// list. Style attributes and event handlers are dropped. The only
// form control that survives is a *disabled* checkbox (GFM task
// lists); interactivity is added by the view, never by note content.

import { chipDatesHTML } from './date-chips.ts';
import { Marked, Renderer, type Tokens, type Token } from 'marked';
import DOMPurify from 'dompurify';
import { parseCheckbox, statusDone, type StatusSet, type TaskStatus } from '@lumi/lfm/status';
import { renderTaskStatuses, renderTaskStatusesKey, withRenderTaskStatuses } from './task-status-current.ts';
import { isLocalFileRef } from './attachments/ref.ts';
import { faviconHost } from './favicons.ts';
import { isMermaidLang, mermaidKind } from './mermaid-detect.ts';
import { tagHue } from './prose-palette.ts';
import { fmt, locale } from './i18n/core.svelte.ts';
import te from './i18n/catalog/editor.ts';
import { isRemoteURL, remoteImageHTML, remoteImageElement } from './remote-images.ts';
import {
  cssLength, dimAttr, encodeHref, imageDestKind, paramsFor, parseImageAlt, parseWikiEmbed, videoHost, wikiKind,
  type EmbedKind, type EmbedParams,
} from '@lumi/lfm/embed-params';

// Allow-list of iframe sources for media embeds. Anything else gets
// scrubbed during sanitisation.
const EMBED_HOST_ALLOWLIST = new Set<string>([
  'www.youtube-nocookie.com',
  'www.youtube.com',
  'player.vimeo.com',
]);

// Referrer policy per embed host. YouTube refuses to play without a
// Referer ("Error 153", owner report #17) and Vimeo's privacy settings
// check it, so video players get the origin only (never the path:
// no book, note or publish slug). Everything else stays no-referrer.
const VIDEO_REFERRER_HOSTS = new Set<string>(['www.youtube-nocookie.com', 'www.youtube.com', 'player.vimeo.com']);

/** The `referrerpolicy` an allow-listed embed iframe gets. */
export function embedReferrerPolicy(host: string): ReferrerPolicy {
  return VIDEO_REFERRER_HOSTS.has(host) ? 'strict-origin-when-cross-origin' : 'no-referrer';
}

/** Marks the task boxes the renderer itself writes (`KEY:n`, n = its number
 *  in the block): a box a note writes as HTML is no task. Random, and never
 *  left in the output. */
const TASK_KEY = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
const ownTask = (t: unknown): string => ` data-lumi-task="${TASK_KEY}:${(t as StatusTok).lumiN ?? ''}"`;
const taskNumber = new WeakMap<Node, string>();
DOMPurify.addHook('uponSanitizeElement', (node, data) => {
  // Only the two tags the renderer writes boxes with. Never a form: a field
  // named `classList` takes the place of the form's own property.
  if (data.tagName !== 'input' && data.tagName !== 'span') return;
  const el = node as Element;
  if (!el.classList.contains('md-task')) return;
  const [key, n] = (el.getAttribute('data-lumi-task') ?? '').split(':');
  if (key !== TASK_KEY) el.classList.remove('md-task');
  else if (n) taskNumber.set(el, n);
});
// An empty `data-task` is a date chip's (date-chips.ts): it numbers nothing.
DOMPurify.addHook('uponSanitizeAttribute', (_node, data) => {
  if (/^data-task-/i.test(data.attrName) || (/^data-task$/i.test(data.attrName) && data.attrValue)) data.keepAttr = false;
});
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  const n = taskNumber.get(node);
  if (n) (node as Element).setAttribute('data-task-at', n);
});

const INPUT_ATTRS = new Set(['type', 'checked', 'disabled', 'class']);

// DOMPurify hook: iframes are checked against the allow-list and
// sandboxed; inputs survive only as disabled checkboxes.
DOMPurify.addHook('uponSanitizeElement', (node, data) => {
  if (data.tagName === 'input') {
    const el = node as HTMLInputElement;
    if ((el.getAttribute('type') ?? '').toLowerCase() !== 'checkbox') {
      el.remove();
      return;
    }
    for (const a of Array.from(el.attributes)) {
      if (!INPUT_ATTRS.has(a.name.toLowerCase())) el.removeAttribute(a.name);
    }
    el.setAttribute('disabled', '');
    return;
  }
  if (data.tagName !== 'iframe') return;
  const el = node as HTMLIFrameElement;
  const src = el.getAttribute('src') ?? '';
  let host: string;
  try {
    const url = new URL(src);
    if (url.protocol !== 'https:' || !EMBED_HOST_ALLOWLIST.has(url.host)) {
      el.remove();
      return;
    }
    host = url.host;
  } catch {
    el.remove();
    return;
  }
  el.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
  el.setAttribute('loading', 'lazy');
  el.setAttribute('referrerpolicy', embedReferrerPolicy(host));
});

// Nothing in rendered note content may make the browser fetch another
// host by itself (WP0.6): a raw HTML <img> pointing elsewhere becomes
// the click-to-load placeholder, and other auto-loading URL attributes
// (video poster, audio/source src, srcset) pointing elsewhere are
// dropped. The allow-listed embed iframes above are the one exception.
const SRCSET_REMOTE = /(?:^|,)\s*(?:https?:)?\/\//i;
/** Attributes the app itself writes on rendered content and trusts: which
 *  book, pane or note an element belongs to, a book file's state, a site's
 *  icon, a panel's row. Written in a note they would point its links and
 *  files at another account's book, have hydrate.ts rebuild an element of its
 *  choice, or act as a row of the panel. */
const APP_DATA = /^data-(?:lumi|fav|prow|leaf$|note-path$)/i;
DOMPurify.addHook('uponSanitizeAttribute', (_node, data) => {
  if (APP_DATA.test(data.attrName)) data.keepAttr = false;
});

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  const el = node as Element;
  if (typeof el.getAttribute !== 'function') return;
  // Embed size (LFM 1.1 §3.14): `data-w` / `data-h` become CSS custom
  // properties only after a strict numeric check; note content never
  // reaches a style attribute as text.
  if (el.hasAttribute('data-w') || el.hasAttribute('data-h')) {
    const w = cssLength(el.getAttribute('data-w'));
    const h = cssLength(el.getAttribute('data-h'));
    if (!w) el.removeAttribute('data-w');
    if (!h) el.removeAttribute('data-h');
    if (w || h) el.setAttribute('style', [w && `--md-embed-w:${w}`, h && `--md-embed-h:${h}`].filter(Boolean).join(';'));
  }
  const tag = el.tagName.toLowerCase();
  if (tag === 'iframe') return;
  if (tag === 'a') markExternalLink(el);
  if (tag === 'img') {
    const src = el.getAttribute('src') ?? '';
    const srcset = el.getAttribute('srcset') ?? '';
    if (isRemoteURL(src) || SRCSET_REMOTE.test(srcset)) {
      const url = isRemoteURL(src) ? src : (srcset.trim().split(/\s+/)[0] ?? '');
      el.replaceWith(remoteImageElement(el.ownerDocument, url, el.getAttribute('alt') ?? ''));
    } else {
      parkLocalSrc(el, 'src');
    }
    return;
  }
  // Book attachments (ATTACHMENTS.md): a local source can only load
  // through the authenticated files API. Park it in `data-lumi-src`;
  // lib/attachments/hydrate.ts swaps in a blob: URL (or a missing chip).
  if (tag === 'video' || tag === 'audio' || tag === 'source') parkLocalSrc(el, 'src');
  else if (tag === 'a' && el.classList.contains('md-embed-file')) parkLocalSrc(el, 'href');
  for (const attr of ['src', 'poster', 'background', 'data']) {
    const v = el.getAttribute(attr);
    if (v && isRemoteURL(v)) el.removeAttribute(attr);
  }
  const set = el.getAttribute('srcset');
  if (set && SRCSET_REMOTE.test(set)) el.removeAttribute('srcset');
});

// Site icons (favicons.ts): an external http(s) link with text gets
// `data-fav="<host>"`, which CSS draws as a 14 px globe before the text
// until the lazy pass swaps in the site's icon from the account's own
// server. Never on embed cards, inside code, or around images only.
function markExternalLink(el: Element): void {
  if (el.classList.contains('md-embed-link') || el.classList.contains('md-embed-file') || el.closest('code, pre, .md-code')) return;
  const host = faviconHost(el.getAttribute('href'));
  if (!host || !(el.textContent ?? '').trim()) return;
  el.setAttribute('data-fav', host);
}

function parkLocalSrc(el: Element, attr: 'src' | 'href'): void {
  const v = el.getAttribute(attr);
  if (!v || !isLocalFileRef(v)) return;
  el.setAttribute('data-lumi-src', v);
  el.removeAttribute(attr);
}

/** Tags and attributes note HTML may never carry. Shared with the
 *  mermaid SVG sanitiser (lib/mermaid.ts), which extends this base. */
export const FORBID_TAGS = ['style', 'script', 'object', 'embed', 'form', 'button', 'textarea', 'select', 'meta', 'link'];
export const FORBID_ATTR = ['style', 'onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur', 'formaction', 'name'];

const PURIFY_CONFIG = {
  USE_PROFILES: { html: true },
  ADD_TAGS: ['iframe'],
  ADD_ATTR: ['allow', 'allowfullscreen', 'frameborder', 'scrolling', 'sandbox', 'loading', 'decoding', 'referrerpolicy', 'target', 'rel', 'controls', 'preload'],
  FORBID_TAGS,
  FORBID_ATTR,
};

function sanitize(html: string): string {
  return DOMPurify.sanitize(html, PURIFY_CONFIG) as unknown as string;
}

export function escapeHTML(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Heading slug: lowercase words joined by `-`, prefixed so it never
 *  clobbers a document property (DOMPurify drops such ids). */
export function slugify(text: string): string {
  const s = text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/&[a-z0-9#]+;/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 64);
  return 'h-' + (s || 'section');
}

// ── footnotes ──────────────────────────────────────────────────────────

/** Footnote state of the current render pass (render is synchronous): the
 *  ids defined, and the numbered ones in order. */
let footnoteDefs: ReadonlyMap<string, unknown> = new Map();
let footnoteOrder: string[] = [];

const FOOTNOTE_DEF = /^\[\^([^\]\s]+)\]:[ \t]+(.*)$/;

/** Lines inside fenced code blocks (never footnotes or tasks). */
function codeLines(lines: string[]): boolean[] {
  const inCode: boolean[] = [];
  let fence: string | null = null;
  for (const l of lines) {
    const m = /^\s{0,3}(`{3,}|~{3,})/.exec(l);
    if (fence) {
      inCode.push(true);
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length) fence = null;
    } else if (m) {
      fence = m[1];
      inCode.push(true);
    } else inCode.push(false);
  }
  return inCode;
}

interface FootnoteScan {
  /** Source without the definition lines: their neighbours meet (§3.12). */
  src: string;
  /** The source line of each line of `src`; null when none was removed. */
  at: number[] | null;
  defs: Map<string, { text: string; line: number }>;
}

function scanFootnotes(src: string): FootnoteScan {
  if (!src.includes('[^')) return { src, at: null, defs: new Map() };
  const lines = src.split('\n');
  const code = codeLines(lines);
  const defs = new Map<string, { text: string; line: number }>();
  const at: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = code[i] ? null : FOOTNOTE_DEF.exec(lines[i]);
    if (!m) at.push(i);
    else if (!defs.has(m[1])) defs.set(m[1], { text: m[2], line: i });
  }
  return defs.size ? { src: at.map((i) => lines[i]).join('\n'), at, defs } : { src, at: null, defs };
}

/** Adds the footnotes referenced in `tokens` to `order`, in document order:
 *  what lexed as a reference, so not one in code or escaped. */
function footnoteRefs(tokens: readonly Token[] | undefined, order: Set<string>): void {
  for (const t of tokens ?? []) {
    if (t.type === 'footnoteRef') order.add(String((t as unknown as { id: string }).id));
    else if (t.type === 'table') {
      for (const c of [(t as Tokens.Table).header, ...(t as Tokens.Table).rows].flat()) footnoteRefs(c.tokens, order);
    } else if (t.type === 'list') footnoteRefs((t as Tokens.List).items, order);
    // An image's alt is plain text.
    else if (t.type !== 'image') footnoteRefs((t as { tokens?: Token[] }).tokens, order);
  }
}

// ── tags that swallow what follows ─────────────────────────────────────

/** Elements whose content the HTML parser or the sanitiser takes with them.
 *  Inline and without a closing tag, one would take the rest of the block:
 *  only the tag goes (SPEC-LFM §3.9), or, for media, it is closed there. */
const SWALLOWS = new Set(['script', 'style', 'title', 'textarea', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'plaintext', 'template', 'svg', 'math', 'audio', 'video', 'select', 'object']);
const SWALLOW_BIT = new Map([...SWALLOWS].map((name, i) => [name, 1 << i]));

/** For every position of an inline text, the elements a closing tag after it
 *  still closes (bits of SWALLOW_BIT). Read once, from the end: a tag in an
 *  escape or a code span closes nothing, and a run of backticks nobody closes
 *  is text. */
interface Closers {
  src: string;
  after: Int32Array;
}

function closersOf(src: string): Closers {
  const n = src.length;
  const after = new Int32Array(n + 2);
  /** Where the next run of exactly that many backticks starts. */
  const runs = new Map<number, number>();
  let run = 0;
  for (let i = n - 1; i >= 0; i--) {
    const c = src.charCodeAt(i);
    run = c === 96 ? run + 1 : 0;
    if (run) {
      const close = runs.get(run);
      after[i] = after[close === undefined ? i + run : close + run];
      if (src.charCodeAt(i - 1) !== 96) runs.set(run, i);
    } else if (c === 92) after[i] = after[i + 2];
    else {
      after[i] = after[i + 1];
      if (c === 60 && src.charCodeAt(i + 1) === 47) {
        CLOSING.lastIndex = i;
        after[i] |= SWALLOW_BIT.get(CLOSING.exec(src)?.[1].toLowerCase() ?? '') ?? 0;
      }
    }
  }
  return { src, after };
}
const CLOSING = /<\/([a-z]+)[\s/>]/iy;

/** `endsWith`, which compares letter by letter; `===` does not. */
const isTail = (all: string, tail: string): boolean => all.length >= tail.length && all.slice(all.length - tail.length) === tail;

/** The texts being lexed, outermost first: emphasis and links are lexed on
 *  their own in the middle of what holds them. */
let closers: Closers[] = [];
const MAX_CLOSERS = 32;

/** Whether something in `src` closes `name` from `from` on. */
function closedLater(name: string, src: string, from: number): boolean {
  if (src.indexOf('</', from) < 0) return false;
  let i = closers.length - 1;
  while (i >= 0 && !isTail(closers[i].src, src)) i--;
  if (i >= 0) closers.length = i + 1; // what was inside is done
  else {
    if (closers.length >= MAX_CLOSERS) closers.shift();
    closers.push(closersOf(src));
  }
  const c = closers[closers.length - 1];
  return (c.after[c.src.length - src.length + from] & (SWALLOW_BIT.get(name) ?? 0)) !== 0;
}

/** The opening tag at the start of `src` when nothing in `src` closes
 *  it, and what stands for it (sanitised like any other HTML of the note). */
function unclosedTag(src: string, tag: RegExp): { raw: string; text: string } | null {
  const name = /^<([a-z]+)(?=[\s/>])/i.exec(src)?.[1].toLowerCase();
  if (!name || !SWALLOWS.has(name)) return null;
  const raw = tag.exec(src)?.[0];
  if (!raw) return null;
  // `<plaintext>` has no closing tag in HTML.
  if (name !== 'plaintext' && closedLater(name, src, raw.length)) return null;
  return { raw, text: /^(?:iframe|audio|video)$/.test(name) ? `${raw}</${name}>` : '' };
}

// ── task markers ───────────────────────────────────────────────────────

// The book's status registry (SPEC-PROJECTS §2.1) the renderer and the
// task helpers read: set by the open book (lib/task-statuses.svelte.ts).
// Part of every block cache key, so a registry change re-renders.
export { setRenderTaskStatuses, renderTaskStatuses, renderTaskStatusesCtx, withRenderTaskStatuses } from './task-status-current.ts';

/** A task marker in the source: the status character's offset, the
 *  status and the modifier (`[x!]` → x, !). */
export interface TaskMarker {
  box: number;
  symbol: string;
  modifier: string;
}

/** Where a drawn task is in the source it was drawn from, and the line as
 *  it was then: a click writes only while that line is still there. */
export interface TaskPlace {
  /** 0-based source line, and the column of its `[`. */
  line: number;
  col: number;
  symbol: string;
  modifier: string;
  text: string;
}

const TASKISH = /(?:[-*+]|\d[.)])[ \t]+\[/;
const bare = (line: string): string => line.replace(/^[\s>*+-]+(?=.)/, '').trimEnd();
const BULLET = /^\s*(?:[-*+]|\d{1,9}[.)])[ \t]+/;

/** The lines a callout is drawn from: its title line and its body, without
 *  the block id that names it. */
interface CalloutParts {
  kind: string;
  fold: string;
  title: string;
  id: string | null;
  body: string;
}

function calloutOf(text: string): CalloutParts | null {
  const lines = text.split('\n');
  const m = CALLOUT.exec(lines[0].trim());
  if (!m) return null;
  // A trailing ` ^id` on the title line names the callout (LFM 1.4 §3.6);
  // only the last token counts (`re ^c1 ^c2` → c2, `re ^c1` stays text).
  let id: string | null = null;
  let title = m[3];
  const tm = MARKER_TEXT.exec(title);
  if (tm) {
    id = tm[2];
    title = title.slice(0, tm.index).replace(/[ \t]+$/, '');
  }
  // Else a trailing ` ^id` on the callout's last line names it (§3.16).
  const last = lines.length - 1;
  if (!id && last > 0) {
    const bm = MARKER_TEXT.exec(lines[last]);
    if (bm && (bm[1] || lines[last].trim().startsWith('^'))) {
      id = bm[2];
      lines[last] = lines[last].slice(0, bm.index).replace(/[ \t]+$/, '');
    }
  }
  return { kind: m[1].toLowerCase(), fold: m[2], title, id, body: lines.slice(1).join('\n') };
}

type TaskBlock = Token & { items?: Token[]; tokens?: Token[]; lumiBody?: Token[]; lumiTasks?: StatusItem[]; lumiFor?: string; lumiPlaces?: KnownPlaces };

/** The places last worked out for a block. `lines` are the lines they came
 *  from; null when those were the block's own `raw`, so that they hold
 *  wherever the source reads like it again. */
interface KnownPlaces {
  start: number;
  lines: readonly string[] | null;
  places: (TaskPlace | null)[];
}

/** What a quote draws: a callout's body is lexed on its own, once. */
const drawnTokens = (t: TaskBlock): Token[] => t.lumiBody ?? t.tokens ?? [];

/**
 * Gives each list item under `tokens` its line in the block, counted from
 * the lexer's own tokens, and keeps the text from its marker on. Before
 * markStatusItems, which cuts markers out of the tokens.
 */
function placeItems(tokens: readonly Token[], line: number): void {
  for (const raw of tokens) {
    const t = raw as TaskBlock;
    if (t.type === 'list') {
      let at = line;
      for (const x of t.items ?? []) {
        const it = x as StatusItem;
        const first = it.raw.split('\n', 1)[0];
        it.lumiAt = { line: at, tail: first.slice(BULLET.exec(first)?.[0].length ?? first.length).trimEnd() };
        placeItems(it.tokens, at);
        at += countNL(it.raw);
      }
    } else if (t.type === 'blockquote') {
      const callout = calloutOf((t as Tokens.Blockquote).text);
      if (callout) t.lumiBody = markedInstance.lexer(callout.body) as Token[];
      placeItems(drawnTokens(t), callout ? line + 1 : line);
    }
    line += countNL(t.raw ?? '');
  }
}

function tasksIn(tokens: readonly Token[], out: StatusItem[]): void {
  for (const raw of tokens) {
    const t = raw as TaskBlock;
    if (t.type === 'blockquote') tasksIn(drawnTokens(t), out);
    else if (t.type === 'list') {
      for (const x of t.items ?? []) {
        const it = x as StatusItem;
        if (it.lumiStatus !== undefined && it.lumiBox) {
          it.lumiBox.lumiN = out.length;
          out.push(it);
        }
        tasksIn(it.tokens, out);
      }
    }
  }
}

/** Marks the task items of a token stream and numbers, in each top-level
 *  block, the ones it draws. Cached streams come again at every keystroke:
 *  a block is looked at once for each status registry. */
function prepareTasks(tokens: readonly Token[]): void {
  const registry = renderTaskStatusesKey();
  for (const raw of tokens) {
    const type = raw.type;
    if (type !== 'list' && type !== 'blockquote') continue;
    const t = raw as TaskBlock;
    if (t.lumiFor === registry) continue;
    t.lumiFor = registry;
    const own = [t];
    if (t.lumiTasks) {
      markStatusItems(own); // done or not, by the new registry
      continue;
    }
    const taskish = TASKISH.test(t.raw);
    if (taskish) placeItems(own, 0);
    markStatusItems(own);
    t.lumiTasks = [];
    if (taskish) tasksIn(own, t.lumiTasks);
  }
}

/** The places of a top-level block's tasks, in the order it draws them.
 *  `split`: the lines given to the lexer; `at`: the source line of each when
 *  footnotes were taken out; `exact`: the block's `raw` is, letter by letter,
 *  whole lines of them.
 *  Null where the source line does not end in the marker the lexer read:
 *  that task is shown, and no click writes. */
function placesOf(t: Token, start: number, split: SourceLines, at: readonly number[] | null, exact = false): (TaskPlace | null)[] {
  const block = t as TaskBlock;
  const tasks = block.lumiTasks ?? [];
  if (!tasks.length) return [];
  const places = lexedPlaces(block, tasks, start, split, exact);
  // Never kept: a definition written inside a block moves the lines below it
  // in the source, and nothing in what the lexer reads.
  // A line the source does not have (atLine) names no marker.
  return at ? places.map((p) => (p && p.line < at.length ? { ...p, line: at[p.line] } : null)) : places;
}

/** The source line of the lexer's `line`. It can count more lines than it was
 *  given (a quote with odd markers): those are the last one. */
const atLine = (at: readonly number[] | null, line: number): number => (at ? (at[line] ?? at[at.length - 1] ?? 0) : line);

/** The same, by the lines given to the lexer: what a block keeps. */
function lexedPlaces(block: TaskBlock, tasks: readonly StatusItem[], start: number, split: SourceLines, exact: boolean): (TaskPlace | null)[] {
  // A cached block on the same lines keeps its places; it may only have moved.
  const known = block.lumiPlaces;
  if (known && (known.lines ? !exact && sameLines(known.lines, split(), start) : exact)) {
    if (known.start !== start) {
      const by = start - known.start;
      known.places = known.places.map((p) => p && { ...p, line: p.line + by });
      known.start = start;
    }
    return known.places;
  }
  const lines = split();
  // A quote with loose lines can come out of the lexer with a line the
  // source does not have: from there on, counting would name a neighbour.
  // (Such a `raw` can also repeat a bullet or lose a `>`: not compared.)
  const raw = block.raw.split('\n');
  let same = 0;
  while (same < raw.length && bare(raw[same]) === bare(lines[start + same] ?? '\n')) same++;
  const places = tasks.map((it) => {
    const n = it.lumiAt?.line ?? same;
    if (n >= same) return null;
    const line = start + n;
    const text = lines[line];
    const tail = it.lumiAt?.tail;
    if (text === undefined || !tail) return null;
    // The id that names a callout is cut from its last line.
    for (const end of [text.trimEnd(), text.replace(MARKER_TEXT, '').trimEnd()]) {
      if (!end.endsWith(tail)) continue;
      const col = end.length - tail.length;
      const cb = parseCheckbox(text, col);
      if (cb && cb.symbol === it.lumiStatus) return { line, col, symbol: cb.symbol, modifier: cb.modifier, text };
    }
    return null;
  });
  block.lumiPlaces = { start, lines: exact ? null : raw.map((_, i) => lines[start + i]), places };
  return places;
}

function sameLines(known: readonly string[], now: readonly string[], start: number): boolean {
  for (let i = 0; i < known.length; i++) if (known[i] !== now[start + i]) return false;
  return true;
}

/** The text given to the lexer, in lines: split only when a block needs
 *  them, not at every keystroke. Every one is a line of the source, letter
 *  by letter (scanFootnotes). */
type SourceLines = () => readonly string[];
function sourceLines(text: string): SourceLines {
  let done: readonly string[] | undefined;
  return () => (done ??= text.split('\n'));
}

/** Whether the `length` characters at `off` are whole lines of `src`. */
const wholeLines = (src: string, off: number, length: number): boolean =>
  (off === 0 || src.charCodeAt(off - 1) === 10) &&
  (src.charCodeAt(off + length - 1) === 10 || off + length === src.length || src.charCodeAt(off + length) === 10);

/** Whether the tokens' own text, put together, is `src` to the letter. */
const readsLike = (tokens: readonly Token[], src: string): boolean => tokens.map((t) => t.raw ?? '').join('') === src;

/** The tasks the reader draws from `src`, in its order. */
export function drawnTasks(src: string): TaskPlace[] {
  if (!TASKISH.test(src)) return [];
  const text = src.replace(/\r\n?/g, '\n');
  const fn = scanFootnotes(text);
  const split = sourceLines(fn.src);
  const tokens = fullLex(undefined, fn.src);
  prepareTasks(tokens);
  const out: TaskPlace[] = [];
  let line = 0;
  for (const t of tokens) {
    for (const p of placesOf(t, line, split, fn.at)) if (p) out.push(p);
    line += countNL(t.raw ?? '');
  }
  return out;
}

/** The marker of the task drawn at `at`, when its line in `src` is still
 *  the one it was drawn from; null when anything in it changed. */
export function taskAtPlace(src: string, at: TaskPlace): TaskMarker | null {
  const eol = /\r\n?|\n/g;
  let from = 0;
  for (let n = 0; n < at.line; n++) {
    if (!eol.exec(src)) return null;
    from = eol.lastIndex;
  }
  const text = src.slice(from, eol.exec(src)?.index ?? src.length);
  return text === at.text ? { box: from + at.col + 1, symbol: at.symbol, modifier: at.modifier } : null;
}

/** Every task the reader draws (`[ ]`, `[x]`, `[/]`, `[x!]` … —
 *  SPEC-PROJECTS §2.2), in its order: not what is in code or in HTML. */
export function taskMarkerInfo(src: string): TaskMarker[] {
  return drawnTasks(src).flatMap((p) => taskAtPlace(src, p) ?? []);
}

/** Offsets (UTF-16) of the status character of each task marker. */
export function taskMarkers(src: string): number[] {
  return taskMarkerInfo(src).map((m) => m.box);
}

/** The single-character ranged change that toggles task `index` (open →
 *  the first DONE, done or cancelled → the first TODO; the modifier
 *  stays), or null when there is no such task or it is a NON_TASK. */
export function taskToggle(src: string, index: number, set: StatusSet = renderTaskStatuses()): { from: number; to: number; insert: string } | null {
  const m = taskMarkerInfo(src)[index];
  if (!m) return null;
  const st = set.of(m.symbol);
  if (st.type === 'NON_TASK') return null;
  return { from: m.box, to: m.box + 1, insert: statusDone(st) ? set.todoSymbol() : set.doneSymbol() };
}

/** The single-character change that advances task `index` to its
 *  status's `next` (a click), or null (no task, or `next` is itself). */
export function taskCycle(src: string, index: number, set: StatusSet = renderTaskStatuses()): { from: number; to: number; insert: string } | null {
  const m = taskMarkerInfo(src)[index];
  if (!m) return null;
  const next = set.of(m.symbol).next;
  if (!next || next === m.symbol) return null;
  return { from: m.box, to: m.box + 1, insert: next };
}

// ── renderer ───────────────────────────────────────────────────────────

const base = new Renderer();
// Short table columns keep their content width (class `nw`, LUMI-206): the
// table sizes by content so the long-text column takes the remaining width.
const baseCell = base.tablecell.bind(base);
base.tablecell = (c: Tokens.TableCell) => {
  const h = baseCell(c);
  return (c as Tokens.TableCell & { nw?: boolean }).nw ? h.replace(/^<(t[hd])/, '<$1 class="nw"') : h;
};
const SHORT_COL = 32;
function markShortColumns(token: Tokens.Table): void {
  token.header.forEach((h, j) => {
    const short = [h, ...token.rows.map((r) => r[j])].every((c) => !c || c.text.length <= SHORT_COL);
    if (!short) return;
    (h as Tokens.TableCell & { nw?: boolean }).nw = true;
    for (const r of token.rows) if (r[j]) (r[j] as Tokens.TableCell & { nw?: boolean }).nw = true;
  });
}

const CALLOUT = /^\[!([A-Za-z][\w-]*)\]([+-]?)[ \t]*(.*)$/;
const CALLOUT_ALIASES: Record<string, string> = {
  summary: 'abstract', tldr: 'abstract', hint: 'tip', important: 'tip', check: 'success', done: 'success',
  help: 'question', faq: 'question', caution: 'warning', attention: 'warning', fail: 'danger', failure: 'danger',
  missing: 'danger', error: 'danger', bug: 'danger', cite: 'quote',
};
const CALLOUT_KINDS = new Set(['note', 'abstract', 'info', 'todo', 'tip', 'success', 'question', 'warning', 'danger', 'example', 'quote', 'comment']);

function cleanLang(lang: string | undefined): string {
  return (lang ?? '').trim().split(/\s+/)[0].replace(/[^\w+#.-]/g, '').slice(0, 24).toLowerCase();
}

const markedInstance = new Marked({ gfm: true, breaks: true, pedantic: false });

markedInstance.use({
  tokenizer: {
    // `[^id]: x` never defines a link, which would hide it (§3.12).
    def: (src: string) => (/^ {0,3}\[\^/.test(src) ? undefined : false),
    tag(src: string) {
      const open = unclosedTag(src, this.rules.inline.tag);
      return open ? { type: 'html', ...open, inLink: this.lexer.state.inLink, inRawBlock: this.lexer.state.inRawBlock, block: false } : false;
    },
  },
  extensions: [
    {
      // ![[target#heading|alias|size|align]] (SPEC-LFM §3.7, §3.14).
      // Alone in a paragraph it lifts to a block embed (paragraph
      // renderer); inline it is an image (file kinds) or a chip.
      name: 'wikiEmbed',
      level: 'inline',
      start: (src: string) => {
        const i = src.indexOf('![[');
        return i >= 0 ? i : undefined;
      },
      tokenizer(src: string) {
        const m = /^!\[\[([^[\]\n]+)\]\]/.exec(src);
        if (!m) return undefined;
        const w = parseWikiEmbed(m[1]);
        if (!w) return undefined;
        return { type: 'wikiEmbed', raw: m[0], embed: w };
      },
      renderer(tok) {
        return wikiEmbedInlineHTML(tok as unknown as WikiEmbedToken);
      },
    },
    {
      // [[target#heading|alias]] (SPEC-LFM §3.7): a link the reader routes
      // through link-open.ts. `[[#h]]` names the current note (1.2).
      name: 'wikilink',
      level: 'inline',
      start: (src: string) => {
        for (let i = src.indexOf('[['); i >= 0; i = src.indexOf('[[', i + 1)) {
          if (i === 0 || (src[i - 1] !== '!' && src[i - 1] !== '\\')) return i;
        }
        return undefined;
      },
      tokenizer(src: string) {
        const m = /^\[\[([^[\]\n]+)\]\]/.exec(src);
        if (!m) return undefined;
        const w = parseWikiLink(m[1]);
        if (!w) return undefined;
        return { type: 'wikilink', raw: m[0], link: w };
      },
      renderer(tok) {
        return wikiLinkHTML((tok as unknown as { link: WikiLink }).link);
      },
    },
    {
      name: 'footnoteRef',
      level: 'inline',
      start: (src: string) => src.indexOf('[^'),
      tokenizer(src: string) {
        const m = /^\[\^([^\]\s]+)\]/.exec(src);
        if (!m || !footnoteDefs.has(m[1])) return undefined;
        return { type: 'footnoteRef', raw: m[0], id: m[1] };
      },
      renderer(tok) {
        const id = String((tok as unknown as { id: string }).id);
        const n = footnoteOrder.indexOf(id) + 1;
        const safe = escapeHTML(id);
        return `<sup class="md-fn-ref"><a href="#fn-${safe}" id="fnref-${safe}" aria-label="${escapeHTML(fmt(te.md.footnote, { n }))}">${n}</a></sup>`;
      },
    },
    {
      // #tag (Obsidian): after a space or at the start, not all digits.
      // Rendered as a coloured chip; the hue is stable per tag name.
      name: 'tag',
      level: 'inline',
      start: (src: string) => {
        const m = /(^|[\s(])#[\p{L}_][\p{L}\p{N}_/-]*/u.exec(src);
        return m ? m.index + m[1].length : undefined;
      },
      tokenizer(src: string) {
        const m = /^#([\p{L}_][\p{L}\p{N}_/-]*)/u.exec(src);
        if (!m) return undefined;
        return { type: 'tag', raw: m[0], name: m[1] };
      },
      renderer(tok) {
        const name = String((tok as unknown as { name: string }).name);
        return `<span class="md-tag" data-hue="${tagHue(name.toLowerCase())}">#${escapeHTML(name)}</span>`;
      },
    },
    {
      // ==highlight== (Obsidian / iA Writer) → <mark>.
      name: 'highlight',
      level: 'inline',
      start: (src: string) => src.indexOf('=='),
      tokenizer(this: { lexer: { inlineTokens(s: string): Token[] } }, src: string) {
        const m = /^==(?=\S)([^=\n]*?\S)==(?!=)/.exec(src);
        if (!m) return undefined;
        return { type: 'highlight', raw: m[0], text: m[1], tokens: this.lexer.inlineTokens(m[1]) };
      },
      renderer(this: { parser: { parseInline(t: Token[]): string } }, tok) {
        return `<mark>${this.parser.parseInline((tok as unknown as { tokens: Token[] }).tokens)}</mark>`;
      },
    },
  ],
  renderer: {
    heading(this: Renderer, { tokens, depth }: Tokens.Heading) {
      const inner = this.parser.parseInline(tokens);
      const id = slugify(inner);
      return `<h${depth} id="${id}" class="md-h">${inner}<a class="md-anchor" href="#${id}" aria-label="${escapeHTML(te.md.anchorLabel)}" title="${escapeHTML(te.md.anchorTitle)}" tabindex="-1">#</a></h${depth}>\n`;
    },
    code(token: Tokens.Code) {
      return withBlockId(codeHTML(token), blockIdOf(token));
    },
    table(this: Renderer, token: Tokens.Table) {
      base.parser = this.parser;
      markShortColumns(token);
      return withBlockId(`<div class="md-table">${base.table(token)}</div>\n`, blockIdOf(token));
    },
    list(this: Renderer, token: Tokens.List) {
      // marked's own list(), so items go through our listitem().
      let body = '';
      for (const item of token.items) body += this.listitem(item);
      const tag = token.ordered ? 'ol' : 'ul';
      const start = token.ordered && token.start !== 1 ? ` start="${token.start}"` : '';
      return withBlockId(`<${tag}${start}>\n${body}</${tag}>\n`, blockIdOf(token));
    },
    image({ href, title, text, raw }: Tokens.Image) {
      // Inline image (block images are lifted by `paragraph`): its size
      // applies, an alignment is consumed and dropped (§3.14).
      const a = parseImageAlt(text ?? '');
      return imageHTML(href, title ?? null, plainAlt(a.alt), paramsFor('inline', a.params), raw);
    },
    paragraph(this: Renderer, token: Tokens.Paragraph) {
      const { tokens } = token;
      if ((token as BlockTok).dropMarker) return '';
      const only = tokens.filter((t) => !(t.type === 'text' && !(t as Tokens.Text).text.trim()));
      if (only.length === 1 && (only[0].type === 'image' || only[0].type === 'wikiEmbed')) {
        return withBlockId(embedBlockHTML(only[0]), blockIdOf(token)) + '\n';
      }
      const id = blockIdOf(token);
      return `<p${id ? ` data-block="${escapeHTML(id)}"` : ''}>${chipDatesHTML(this.parser.parseInline(tokens), true)}</p>\n`;
    },
    blockquote(this: Renderer, token: Tokens.Blockquote) {
      const c = calloutOf(token.text);
      if (!c) {
        base.parser = this.parser;
        return withBlockId(base.blockquote(token), blockIdOf(token));
      }
      const { title, id: calloutId, fold } = c;
      const raw = c.kind;
      const kind = CALLOUT_ALIASES[raw] ?? (CALLOUT_KINDS.has(raw) ? raw : 'note');
      const titleHtml = title ? markedInstance.parseInline(title, { async: false }) as string : escapeHTML(raw[0].toUpperCase() + raw.slice(1));
      const bodyHtml = c.body.trim() ? parseBlocks((token as TaskBlock).lumiBody ?? (markedInstance.lexer(c.body) as Token[])) : '';
      const data = calloutId ? ` data-block="${escapeHTML(calloutId)}"` : '';
      if (fold) {
        return `<details class="md-callout" data-callout="${kind}"${data}${fold === '+' ? ' open' : ''}><summary class="md-callout-title">${titleHtml}</summary><div class="md-callout-body">${bodyHtml}</div></details>\n`;
      }
      return `<div class="md-callout" data-callout="${kind}"${data}><p class="md-callout-title">${titleHtml}</p>${bodyHtml ? `<div class="md-callout-body">${bodyHtml}</div>` : ''}</div>\n`;
    },
    checkbox(tok: Tokens.Checkbox) {
      const st = (tok as StatusTok).lumiStatus;
      if (st === undefined || st === ' ' || st === 'x' || st === 'X') return `<input type="checkbox" class="md-task"${ownTask(tok)}${tok.checked ? ' checked' : ''} disabled> `;
      // A non-GFM status (SPEC-PROJECTS §2): its icon in its tone. NON_TASK
      // markers are a bullet, not a checkbox.
      const s = renderTaskStatuses().of(st);
      const cls = `md-task md-st md-st-i-${iconClass(s.icon)} md-st-t-${toneClass(s.tone)}`;
      wantStatusStyles();
      if (s.type === 'NON_TASK') return `<span class="${cls} md-st-bullet"${ownTask(tok)} role="img" aria-label="${escapeHTML(s.name)}"></span> `;
      return `<input type="checkbox" class="${cls}"${ownTask(tok)}${tok.checked ? ' checked' : ''} disabled> `;
    },
    listitem(this: Renderer, item: Tokens.ListItem) {
      base.parser = this.parser;
      let html = base.listitem(item);
      const it = item as StatusItem;
      if (item.task) {
        let attrs = `class="md-task-item${item.checked ? ' done' : ''}"`;
        const plain = it.lumiStatus === undefined || ((it.lumiStatus === ' ' || it.lumiStatus === 'x' || it.lumiStatus === 'X') && !it.lumiMod);
        if (!plain && it.lumiStatus !== undefined) {
          // The status as a code point: DOMPurify trims attribute values,
          // and the space is a status.
          const t = renderTaskStatuses().of(it.lumiStatus).type;
          attrs = `class="md-task-item md-st-item md-st-${t.toLowerCase().replace('_', '-')}${item.checked ? ' done' : ''}" data-st-cp="${it.lumiStatus.charCodeAt(0)}"`;
          if (it.lumiMod) attrs += ` data-mod="${escapeHTML(it.lumiMod)}"`;
          if (it.lumiMod) wantStatusStyles();
        }
        html = html.replace(/^<li>/, `<li ${attrs}>`);
        // The due date as a chip that turns warning when overdue (SPEC-QUADRO-VIVO
        // §7): open tasks only, the item's own text (not its sublist).
        const ty = it.lumiStatus === undefined ? (item.checked ? 'DONE' : 'TODO') : renderTaskStatuses().of(it.lumiStatus).type;
        html = headChips(html, ty !== 'DONE' && ty !== 'CANCELLED' && ty !== 'NON_TASK', true);
      } else {
        html = headChips(html, true, false);
      }
      return withBlockId(html, blockIdOf(item));
    },
  },
});

/** Date tokens of a list item's own text (before any nested list) as
 *  chips (lib/date-chips.ts); the first due of an open task is also the
 *  `.md-due` chip that turns overdue (SPEC-QUADRO-VIVO §7). */
function headChips(html: string, open: boolean, dueMark: boolean): string {
  const cut = html.search(/<(?:ul|ol)[\s>]/);
  if (cut < 0) return chipDatesHTML(html, open, dueMark);
  return chipDatesHTML(html.slice(0, cut), open, dueMark) + html.slice(cut);
}

function codeHTML({ text, lang }: Tokens.Code): string {
  const l = cleanLang(lang);
  const cls = l ? ` class="language-${l}"` : '';
  if (l === 'math' || l === 'latex' || l === 'tex') {
    return `<div class="md-math" data-lang="math"><code>${escapeHTML(text)}</code></div>\n`;
  }
  if (isMermaidLang(l)) {
    // Drawn by lib/mermaid.ts (lazy chunk) after the DOM pass; until
    // then — and on surfaces without that pass — the source shows.
    return `<div class="md-mermaid" data-lang="mermaid" data-kind="${mermaidKind(text)}"><pre class="md-mermaid-src"><code class="language-mermaid">${escapeHTML(text)}</code></pre></div>\n`;
  }
  return `<div class="md-code" data-lang="${l}"><pre><code${cls}>${escapeHTML(text)}</code></pre></div>\n`;
}

/** A nested document (callout bodies) as HTML, block ids marked. */
function parseBlocks(tokens: Token[]): string {
  markStatusItems(tokens);
  markBlockIds(tokens);
  return markedInstance.parser(tokens);
}

// ── task statuses (LFM 1.3 §3.4, SPEC-PROJECTS §2.2) ───────────────────

type StatusTok = Tokens.Checkbox & { lumiStatus?: string; lumiMod?: string; lumiN?: number };
type StatusItem = Tokens.ListItem & { lumiStatus?: string; lumiMod?: string; lumiBox?: StatusTok | null; lumiAt?: { line: number; tail: string } };

const iconClass = (t: string | undefined) => (t && /^[a-z0-9-]{1,32}$/.test(t) ? t : 'circle');
const toneClass = (t: string | undefined) => (t && /^[a-z0-9-]{1,32}$/.test(t) ? t : 'muted');

let stylesWanted = false;
/** The status icons' rules load on the first non-GFM marker rendered. */
function wantStatusStyles(): void {
  if (stylesWanted || typeof document === 'undefined') return;
  stylesWanted = true;
  void import('./task-status-icons.ts').then((m) => m.ensureStatusStyles());
}

/**
 * Turns list items that start with a status marker marked does not know
 * (`[/]`, `[-]`, `[x!]`, `[ ?]` …) into task items: the marker leaves the
 * item's text and becomes a checkbox token carrying the status. GFM
 * tasks (`[ ]`, `[x]`) keep marked's own token and gain the status only
 * when it matters. Idempotent (cached token streams pass again).
 */
function markStatusItems(tokens: Token[]): void {
  for (const t of tokens) {
    if (t.type === 'list') {
      for (const raw of (t as Tokens.List).items) {
        const it = raw as StatusItem;
        if (!it.task && it.lumiStatus === undefined) statusItem(it, (t as Tokens.List).loose);
        else if (it.task && it.lumiStatus === undefined) {
          // marked's own task: `[ ]` / `[x]` / `[X]`.
          const cb = parseCheckbox(it.raw.replace(/^\s*(?:[-*+]|\d{1,9}[.)])\s+/, ''), 0);
          if (cb) {
            it.lumiStatus = cb.symbol;
            it.lumiBox = findCheckbox(it);
            if (it.lumiBox) it.lumiBox.lumiStatus = cb.symbol;
          }
        }
        if (it.lumiStatus !== undefined) {
          // Done-ness follows the registry (re-evaluated on every pass).
          it.checked = statusDone(renderTaskStatuses().of(it.lumiStatus));
          if (it.lumiBox) it.lumiBox.checked = it.checked;
        }
        markStatusItems(it.tokens);
      }
    } else if (t.type === 'blockquote') {
      markStatusItems(drawnTokens(t));
    }
  }
}

function findCheckbox(it: Tokens.ListItem): StatusTok | null {
  for (const c of it.tokens) {
    if (c.type === 'checkbox') return c as StatusTok;
    const kids = (c as { tokens?: Token[] }).tokens;
    if ((c.type === 'paragraph' || c.type === 'text') && kids?.[0]?.type === 'checkbox') return kids[0] as StatusTok;
  }
  return null;
}

function statusItem(it: StatusItem, loose: boolean): void {
  const cb = parseCheckbox(it.text, 0);
  if (!cb) return;
  const first = it.tokens[0] as (Tokens.Text | Tokens.Paragraph) | undefined;
  if (first && first.type !== 'text' && first.type !== 'paragraph') return;
  if (first && !first.text.startsWith(it.text.slice(0, cb.end))) return;
  const set = renderTaskStatuses();
  const st = set.of(cb.symbol);
  const box: StatusTok = { type: 'checkbox', raw: it.text.slice(0, cb.end) + ' ', checked: statusDone(st), lumiStatus: cb.symbol, lumiMod: cb.modifier };
  it.task = true;
  it.checked = box.checked;
  it.lumiStatus = cb.symbol;
  it.lumiMod = cb.modifier;
  it.lumiBox = box;
  it.text = it.text.slice(cb.end).replace(/^[ \t]+/, '');
  if (first) {
    const rest = first.text.slice(cb.end).replace(/^[ \t]+/, '');
    first.raw = first.raw.slice(Math.max(0, first.raw.indexOf(']') + 1)).replace(/^[ \t]+/, '');
    first.text = rest;
    (first as { tokens?: Token[] }).tokens = rest ? (markedInstance.Lexer.lexInline(rest, markedInstance.defaults) as Token[]) : [];
    if (!rest) it.tokens.shift();
  }
  const head = it.tokens[0] as (Tokens.Paragraph & { tokens?: Token[] }) | undefined;
  if (loose && head && head.type === 'paragraph' && head.tokens) head.tokens.unshift(box);
  else if (loose) it.tokens.unshift({ type: 'paragraph', raw: box.raw, text: box.raw, tokens: [box] } as Tokens.Paragraph);
  else it.tokens.unshift(box);
}

// ── block ids (SPEC-LFM 1.2 §3.16) ──────────────────────────────────────

/** A token that may carry a block id: its own trailing marker (persistent,
 *  the marker is cut from its inline tokens) or one named by a marker
 *  paragraph right after it (recomputed on every pass). */
type BlockTok = Token & { blockId?: string; nextId?: string; dropMarker?: boolean; tokens?: Token[]; items?: Token[] };

/** ` ^id` at the end of a text token (group 1: the whitespace before it). */
const MARKER_TEXT = /(^|[ \t])\^([A-Za-z0-9-]+)[ \t]*$/;
const MARKER_PARA = /^\^([A-Za-z0-9-]+)$/;
const NEXT_ELIGIBLE = new Set(['paragraph', 'list', 'blockquote', 'table', 'code']);

/** A block a marker alone below it may name; an embed is not one. */
function nextEligible(t: BlockTok): boolean {
  if (!NEXT_ELIGIBLE.has(t.type)) return false;
  if (t.type !== 'paragraph') return true;
  const only = (t.tokens ?? []).filter((c) => !(c.type === 'text' && !(c as Tokens.Text).text.trim()));
  return only.length !== 1 || (only[0].type !== 'image' && only[0].type !== 'wikiEmbed');
}

function blockIdOf(t: unknown): string | null {
  const b = t as BlockTok;
  return b.blockId ?? b.nextId ?? null;
}

function withBlockId(html: string, id: string | null): string {
  return id ? html.replace(/^<([a-z0-9]+)/i, `<$1 data-block="${escapeHTML(id)}"`) : html;
}

/** Cut a trailing ` ^id` from inline tokens; the id, or null. */
function takeMarker(inl: Token[] | undefined): string | null {
  if (!inl?.length) return null;
  const last = inl[inl.length - 1] as Tokens.Text & { tokens?: Token[] };
  if (last.type !== 'text') return null;
  const m = MARKER_TEXT.exec(last.text);
  if (!m) return null;
  if (!m[1] && (m.index !== 0 || (inl.length > 1 && inl[inl.length - 2].type !== 'br'))) return null;
  if (last.tokens?.length) {
    // A list item's block-level text token: its inline tokens hold the marker.
    if (takeMarker(last.tokens) === null) return null;
  }
  const rest = last.text.slice(0, m.index).replace(/[ \t]+$/, '');
  if (rest) {
    last.text = rest;
  } else {
    inl.pop();
    if (inl.length && inl[inl.length - 1].type === 'br') inl.pop();
  }
  return m[2];
}

/** Mark block ids on sibling block tokens (idempotent). */
function markBlockIds(tokens: Token[]): void {
  let prev: BlockTok | null = null;
  for (const raw of tokens) {
    const t = raw as BlockTok;
    if (t.type === 'space' || t.type === 'def') continue;
    t.nextId = undefined;
    if (t.type === 'paragraph') {
      const text = (t as Tokens.Paragraph).text.trim();
      const solo = MARKER_PARA.exec(text);
      if (solo && prev && nextEligible(prev) && !prev.dropMarker) {
        prev.nextId = solo[1];
        t.dropMarker = true;
        prev = t;
        continue;
      }
      t.dropMarker = false;
      if (!solo) {
        const id = takeMarker(t.tokens);
        if (id) t.blockId = id;
      }
    } else if (t.type === 'list') {
      for (const it of (t.items ?? []) as BlockTok[]) {
        const first = (it.tokens ?? []).find((c) => c.type !== 'checkbox') as BlockTok | undefined;
        if (first && (first.type === 'text' || first.type === 'paragraph')) {
          const id = takeMarker(first.tokens);
          if (id) it.blockId = id;
        }
        if (it.tokens) markBlockIds(it.tokens);
      }
    } else if (t.type === 'blockquote' && t.tokens) {
      markBlockIds(t.tokens);
      const kids = t.tokens.filter((c) => c.type !== 'space') as BlockTok[];
      const last = kids[kids.length - 1];
      if (last?.type === 'paragraph' && last.blockId) {
        t.blockId = last.blockId;
        last.blockId = undefined;
      }
    }
    prev = t;
  }
}

export interface RenderOptions {
  /** Absolute base URL for relative image / link resolution. Optional. */
  baseURL?: string;
  /** Per-document state for a view that keeps re-rendering one note
   *  (see DocRenderCache). Without it, blocks go through a shared LRU. */
  cache?: DocRenderCache;
  /** The task status registry to render with (a cross-book pane's book,
   *  SPEC-PARTE2 §3.1). Absent: the open book's (task-status-current). */
  taskStatuses?: readonly TaskStatus[] | null;
}

export interface MdBlock {
  /** Stable identity for keyed rendering (source + occurrence). */
  key: string;
  /** 0-based source line the block starts at. */
  line: number;
  /** 0-based line after the block's last line. */
  endLine: number;
  html: string;
  /** Its tasks: the box drawn with `data-task-at="n"` is `tasks[n]`. */
  tasks?: readonly (TaskPlace | null)[];
}

// Shared HTML per block source (+ render context) for callers without a
// document cache: hover cards, kanban cards, canvas nodes, table
// widgets. Small snippets, so a small LRU is enough.
const blockCache = new Map<string, string>();
const CACHE_MAX = 800;

function cacheGet(k: string): string | undefined {
  const v = blockCache.get(k);
  if (v !== undefined) {
    blockCache.delete(k);
    blockCache.set(k, v);
  }
  return v;
}
function cacheSet(k: string, v: string): void {
  blockCache.set(k, v);
  if (blockCache.size > CACHE_MAX) blockCache.delete(blockCache.keys().next().value as string);
}

/**
 * Per-document render state for a view that re-renders one note as it
 * changes (reader, split preview). It replaces the shared LRU for that
 * note, which stopped hitting at all once a note had more top-level
 * blocks than the LRU held (a sequential scan over a smaller LRU):
 * - two-generation block cache: the HTML of the previous render is
 *   this render's lookup table, so its size tracks the note;
 * - incremental lexing: only the blocks around the edit are lexed
 *   again, from the blank line before the change to the second token
 *   after it where the old and new token streams realign; anything it
 *   cannot prove falls back to a full lex.
 */
export class DocRenderCache {
  /** Lexer input of the previous render (after embeds and footnotes). */
  text = '';
  tokens: Token[] = [];
  /** Start offset of each token in `text`. */
  starts: number[] = [];
  /** Footnote ids the tokens were lexed with (inline lexing reads them). */
  notes = '';
  /** The previous text may have had reference definitions. */
  defs = false;
  /** The tokens' own text is `text` to the letter (an odd quote's is not). */
  exact = false;
  html = new Map<string, string>();
  /** Full lexes vs incremental ones (tests and benchmarks). */
  stats = { full: 0, incremental: 0 };
}

export function createDocRenderCache(): DocRenderCache {
  return new DocRenderCache();
}

/** Reference definitions (`[x]: url`, also inside quotes and lists)
 *  register document-wide links that inline lexing reads, so their
 *  lexing is not local. Any `]:` at all (footnote definitions are
 *  already out) means a full lex: cheap to test, never wrong. */
const mayHaveRefDefs = (text: string) => text.includes(']:');

/** Blocks that always end at a blank line, so the blank line after one
 *  is a hard boundary. A list, indented code or an HTML block can run
 *  on past it. */
const CLOSED_BEFORE_BLANK = new Set(['paragraph', 'heading', 'hr', 'blockquote', 'table']);

function fullLex(cache: DocRenderCache | undefined, text: string): Token[] {
  const tokens = markedInstance.lexer(text) as Token[];
  if (cache) {
    cache.stats.full++;
    cache.tokens = tokens;
    cache.starts = offsetsOf(tokens);
    cache.exact = readsLike(tokens, text);
  }
  return tokens;
}

function offsetsOf(tokens: readonly Token[], base = 0): number[] {
  const out: number[] = new Array(tokens.length);
  let off = base;
  for (let i = 0; i < tokens.length; i++) {
    out[i] = off;
    off += (tokens[i].raw ?? '').length;
  }
  return out;
}

/** Lex `text`, reusing the previous token stream of `cache` around the
 *  edit when that is provably equal to a full lex. */
function lexWithCache(cache: DocRenderCache, text: string, notes: string): Token[] {
  const prev = cache.text;
  const old = cache.tokens;
  const starts = cache.starts;
  const defs = mayHaveRefDefs(text);
  const canReuse = old.length > 0 && notes === cache.notes && !defs && !cache.defs && joinedLength(old) === prev.length;
  cache.text = text;
  cache.notes = notes;
  cache.defs = defs;
  if (!canReuse) return fullLex(cache, text);
  if (prev === text) return old;

  // Common prefix / suffix of the old and new source.
  const max = Math.min(prev.length, text.length);
  let p = 0;
  while (p < max && prev.charCodeAt(p) === text.charCodeAt(p)) p++;
  let s = 0;
  while (s < max - p && prev.charCodeAt(prev.length - 1 - s) === text.charCodeAt(text.length - 1 - s)) s++;
  const delta = text.length - prev.length;
  const end = (i: number) => starts[i] + (old[i].raw ?? '').length;

  // Start: the first token touched by the change, backed off to a token
  // that follows a hard blank-line boundary (or the start), strictly
  // before the change.
  let i = 0;
  while (i < old.length && end(i) < p) i++;
  let k = Math.min(i, old.length - 1);
  const hardStart = (x: number) => x === 0 || (old[x - 1].type === 'space' && end(x - 1) < p
    && (x === 1 || (CLOSED_BEFORE_BLANK.has(old[x - 2].type) || isClosedFence(old[x - 2]))));
  while (k > 0 && !hardStart(k)) k--;
  // End: the first blank line wholly inside the unchanged suffix, plus
  // the token after it; both must come back identical.
  const suffixFrom = prev.length - s;
  let j = i;
  while (j < old.length && !(starts[j] >= suffixFrom && old[j].type === 'space')) j++;
  let sliceEndOld: number;
  let verify = 0;
  if (j + 1 < old.length) {
    sliceEndOld = end(j + 1);
    verify = 2;
  } else {
    j = old.length - 1;
    sliceEndOld = prev.length;
  }
  const from = starts[k];
  const to = sliceEndOld + delta;
  if (to < from || to > text.length) return fullLex(cache, text);
  const fresh = markedInstance.lexer(text.slice(from, to)) as Token[];
  if (verify) {
    const n = fresh.length;
    if (n < 2 || fresh[n - 2].raw !== old[j].raw || fresh[n - 1].raw !== old[j + 1].raw) return fullLex(cache, text);
  }
  if (joinedLength(fresh) !== to - from) return fullLex(cache, text);
  const tail = old.slice(j + 1 + (verify ? 0 : 1));
  const tokens = old.slice(0, k).concat(verify ? fresh.slice(0, -1) : fresh, tail);
  cache.tokens = tokens;
  cache.starts = starts.slice(0, k).concat(
    offsetsOf(verify ? fresh.slice(0, -1) : fresh, from),
    starts.slice(j + 1 + (verify ? 0 : 1)).map((x) => x + delta),
  );
  cache.exact &&= readsLike(fresh, text.slice(from, to));
  cache.stats.incremental++;
  return tokens;
}

/** A fenced code block (an unclosed fence runs to the end, so one
 *  followed by anything is closed). */
function isClosedFence(t: Token): boolean {
  return t.type === 'code' && (t as Tokens.Code).codeBlockStyle !== 'indented';
}

function joinedLength(tokens: readonly Token[]): number {
  let n = 0;
  for (const t of tokens) n += (t.raw ?? '').length;
  return n;
}

let renderCount = 0;
/** Blocks actually parsed + sanitised (cache misses) — for tests. */
export function renderStats(): { parsed: number } {
  return { parsed: renderCount };
}

function countNL(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 10) n++;
  return n;
}

/**
 * Render markdown into sanitised top-level blocks, each with the
 * source line it starts at. Unchanged blocks come from the cache.
 */
export function renderBlocks(src: string, opts: RenderOptions = {}): MdBlock[] {
  if (!src) return [];
  if (opts.taskStatuses !== undefined) {
    const { taskStatuses, ...rest } = opts;
    return withRenderTaskStatuses(taskStatuses, () => renderBlocks(src, rest));
  }
  const text = src.replace(/\r\n?/g, '\n');
  const fn = scanFootnotes(text);
  footnoteDefs = fn.defs;
  const doc = opts.cache;
  const tokens = doc ? lexWithCache(doc, fn.src, [...fn.defs.keys()].join('\u0001')) : fullLex(undefined, fn.src);
  // Numbers: the body's references, then those of each used definition.
  const order = new Set<string>();
  const notes = new Map<string, Token[]>();
  if (fn.defs.size) footnoteRefs(tokens, order);
  for (const id of order) {
    const inner = markedInstance.Lexer.lexInline(fn.defs.get(id)!.text, markedInstance.defaults) as Token[];
    notes.set(id, inner);
    footnoteRefs(inner, order); // a Set is walked with what is added meanwhile
  }
  footnoteOrder = [...order];
  const orderKey = footnoteOrder.join('\u0001');
  // Incremental lexing only runs without reference definitions, so an
  // empty links map is exact there.
  const links = (tokens as unknown as { links?: Record<string, unknown> }).links ?? {};
  const ctx = orderKey + '\u0002' + Object.keys(links).join('\u0001') + '\u0002' + (opts.baseURL ?? '') + '\u0002' + renderTaskStatusesKey() + '\u0002' + locale();
  const split = sourceLines(fn.src);
  prepareTasks(tokens as Token[]);
  markBlockIds(tokens as Token[]);
  const prevHTML = doc?.html;
  const nextHTML = doc ? new Map<string, string>() : null;

  const out: MdBlock[] = [];
  const seen = new Map<string, number>();
  let line = 0;
  let off = 0;
  // Without a document cache no block is cached either: nothing to gain.
  const exact = doc?.exact ?? false;
  for (const tok of tokens as Token[]) {
    const raw = tok.raw ?? '';
    const start = line;
    line += countNL(raw);
    const from = off;
    off += raw.length;
    if (tok.type === 'space' || tok.type === 'def') continue;
    const bid = blockIdOf(tok);
    const ck = raw + (bid ? '\u0003' + bid : '') + ((tok as BlockTok).dropMarker ? '\u0004' : '') + '\u0000' + ctx;
    let html = nextHTML ? (nextHTML.get(ck) ?? prevHTML!.get(ck)) : cacheGet(ck);
    if (html === undefined) {
      renderCount++;
      const list = [tok] as unknown as Token[] & { links: unknown };
      list.links = links;
      html = sanitize(markedInstance.parser(list as unknown as Token[]));
      if (opts.baseURL) html = resolveRelativeURLs(html, opts.baseURL);
      if (!nextHTML) cacheSet(ck, html);
    }
    nextHTML?.set(ck, html);
    if (!html.trim()) continue;
    const n = (seen.get(raw) ?? 0) + 1;
    seen.set(raw, n);
    // A block's end is its last non-blank line + 1.
    const trailing = raw.length - raw.trimEnd().length;
    const end = Math.max(start + 1, line - countNL(raw.slice(raw.length - trailing)) + 1);
    const block: MdBlock = { key: `${n}:${raw}`, line: atLine(fn.at, start), endLine: atLine(fn.at, end - 1) + 1, html };
    const tasks = placesOf(tok, start, split, fn.at, exact && wholeLines(fn.src, from, raw.length));
    if (tasks.length) block.tasks = tasks;
    out.push(block);
  }

  if (notes.size) {
    const items = [...notes]
      .map(([id, inner]) => {
        const safe = escapeHTML(id);
        const body = markedInstance.Parser.parseInline(inner, markedInstance.defaults);
        return `<li id="fn-${safe}">${body} <a href="#fnref-${safe}" class="md-fn-back" aria-label="${escapeHTML(te.md.backToRef)}">↩</a></li>`;
      })
      .join('');
    const html = sanitize(`<section class="md-footnotes" aria-label="${escapeHTML(te.md.footnotes)}"><ol>${items}</ol></section>`);
    const firstLine = Math.min(...footnoteOrder.map((id) => fn.defs.get(id)!.line));
    out.push({ key: 'footnotes', line: Math.max(firstLine, out.length ? out[out.length - 1].line : 0), endLine: (fn.at ? countNL(text) : line) + 1, html });
  }
  footnoteDefs = new Map();
  footnoteOrder = [];
  closers = [];
  if (doc && nextHTML) doc.html = nextHTML;
  return out;
}

/** Joined HTML of rendered blocks (each wrapped with its source line). */
export function blocksToHTML(blocks: readonly MdBlock[]): string {
  return blocks.map((b) => `<div class="md-b" data-line="${b.line}">${b.html}</div>`).join('');
}

/**
 * Render markdown source to a sanitised HTML string suitable for
 * dropping into a `{@html ...}` Svelte tag. Never executes scripts;
 * stylesheets are dropped; only allow-listed iframes survive.
 */
export function renderMarkdown(src: string, opts: RenderOptions = {}): string {
  if (!src) return '';
  return blocksToHTML(renderBlocks(src, opts));
}

// ── embeds (SPEC-LFM §3.7, §3.11, §3.14) ─────────────────────────────────

interface WikiEmbedToken {
  raw: string;
  embed: NonNullable<ReturnType<typeof parseWikiEmbed>>;
}

/** Plain text of an alt written in markdown (`*a* b` → `a b`, `\|` → `|`). */
function plainAlt(md: string): string {
  if (!/[\\*_`~=<&[#$!]/.test(md)) return md;
  const defs = footnoteDefs;
  footnoteDefs = new Map(); // a reference in an alt is text
  const html = markedInstance.parseInline(md, { async: false }) as string;
  footnoteDefs = defs;
  return decodeEntities(html.replace(/<[^>]*>/g, ''));
}

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|amp|lt|gt|quot|#39);/gi, (_m, e: string) => {
    const k = e.toLowerCase();
    if (k === 'amp') return '&';
    if (k === 'lt') return '<';
    if (k === 'gt') return '>';
    if (k === 'quot') return '"';
    if (k.startsWith('#x')) return String.fromCodePoint(parseInt(k.slice(2), 16));
    return String.fromCodePoint(Number(k.slice(1)));
  });
}

/** `data-w` / `data-h` attributes of validated params (the sanitiser
 *  turns them into custom properties). */
function sizeAttrs(p: EmbedParams): string {
  return (p.width ? ` data-w="${dimAttr(p.width)}"` : '') + (p.height ? ` data-h="${dimAttr(p.height)}"` : '');
}

/** An `<img>` (or the remote placeholder), captioned when titled. */
function imageHTML(href: string, title: string | null, alt: string, p: EmbedParams, raw: string, extra = ''): string {
  if (isRemoteURL(href)) return remoteImageHTML(href, alt);
  const t = title ? escapeHTML(title) : '';
  const img = `<img src="${escapeHTML(href)}" alt="${escapeHTML(alt)}"${t ? ` title="${t}"` : ''}${sizeAttrs(p)}${raw ? ` data-er="${escapeHTML(raw)}"` : ''}${extra} loading="lazy" decoding="async">`;
  return t ? `<span class="md-figure">${img}<span class="md-caption">${t}</span></span>` : img;
}

// ── plain wikilinks (SPEC-LFM §3.7, 1.2 §3.16) ─────────────────────────────

export interface WikiLink {
  target: string;
  heading?: string;
  alias?: string;
}

/** `target#heading|alias` (trimmed; empty target = the current note, 1.2). */
export function parseWikiLink(inner: string): WikiLink | null {
  const bar = inner.indexOf('|');
  const head = bar >= 0 ? inner.slice(0, bar) : inner;
  const hash = head.indexOf('#');
  const target = (hash >= 0 ? head.slice(0, hash) : head).trim();
  const heading = hash >= 0 ? head.slice(hash + 1).trim() : '';
  if (!target && !heading) return null;
  const out: WikiLink = { target };
  if (heading) out.heading = heading;
  if (bar >= 0) {
    const alias = inner.slice(bar + 1).trim();
    if (alias) out.alias = alias;
  }
  return out;
}

/** Display text of a wikilink: the alias, else `target › heading`. */
export function wikiLabel(w: WikiLink): string {
  if (w.alias) return w.alias;
  if (!w.heading) return w.target;
  return w.target ? `${w.target} › ${w.heading}` : w.heading;
}

/** The `[[…]]` text routed by link-open.ts (no alias). */
export function wikiRaw(w: { target: string; heading?: string }): string {
  return w.target + (w.heading ? '#' + w.heading : '');
}

function wikiLinkHTML(w: WikiLink): string {
  return `<a class="md-wikilink" href="#" data-wiki-link="${escapeHTML(wikiRaw(w))}"${wikiAttrs(w)}>${escapeHTML(wikiLabel(w))}</a>`;
}

function wikiAttrs(w: { target: string; heading?: string; alias?: string }): string {
  return ` data-wiki="${escapeHTML(w.target)}"`
    + (w.heading ? ` data-wiki-heading="${escapeHTML(w.heading)}"` : '')
    + (w.alias ? ` data-wiki-alias="${escapeHTML(w.alias)}"` : '');
}

function wikiSrc(w: WikiEmbedToken['embed']): string {
  return encodeHref(w.target) + (w.heading ? '#' + encodeHref(w.heading) : '');
}

/** Inline `![[…]]`: an image for image files, else a chip. */
function wikiEmbedInlineHTML(tok: WikiEmbedToken): string {
  const w = tok.embed;
  const p = paramsFor('inline', w.params);
  if (wikiKind(w.target) === 'image') {
    return imageHTML(wikiSrc(w), null, w.alias ?? w.target, p, tok.raw, ` class="md-wiki-embed"${wikiAttrs(w)}`);
  }
  const label = wikiLabel(w);
  return `<span class="md-wiki-embed"${wikiAttrs(w)}${sizeAttrs(p)} data-er="${escapeHTML(tok.raw)}">${escapeHTML(label)}</span>`;
}

interface EmbedSpec {
  kind: EmbedKind;
  raw: string;
  params: EmbedParams;
  src?: string;
  alt?: string;
  title?: string;
  id?: string;
  wiki?: WikiEmbedToken['embed'];
}

/** A paragraph's only image / `![[…]]` → a block embed. */
function embedBlockHTML(tok: Token): string {
  let spec: EmbedSpec;
  if (tok.type === 'wikiEmbed') {
    const t = tok as unknown as WikiEmbedToken;
    const w = t.embed;
    const kind = wikiKind(w.target);
    spec = { kind, raw: t.raw, params: paramsFor(kind, w.params), wiki: w };
    if (kind !== 'note') {
      spec.src = wikiSrc(w);
      spec.alt = w.alias ?? w.target;
    }
  } else {
    const t = tok as Tokens.Image;
    const a = parseImageAlt(t.text ?? '');
    const kind = imageDestKind(t.href);
    spec = { kind, raw: t.raw, params: paramsFor(kind, a.params), src: t.href, alt: plainAlt(a.alt) };
    if (t.title) spec.title = t.title;
    const host = videoHost(t.href);
    if (host) spec.id = host.id;
  }
  return embedHTML(spec);
}

const EXTERNAL = 'target="_blank" rel="noopener noreferrer"';

function embedHTML(e: EmbedSpec): string {
  const p = e.params;
  const cls = `md-embed md-embed-${e.kind}${p.align ? ` md-align-${p.align}` : ''}`;
  const alt = e.alt ?? '';
  const data = ` data-kind="${e.kind}"${sizeAttrs(p)} data-er="${escapeHTML(e.raw)}"`
    + (e.alt !== undefined ? ` data-alt="${escapeHTML(alt)}"` : '')
    + (e.title ? ` data-title="${escapeHTML(e.title)}"` : '');
  const src = e.src ?? '';
  const remote = isRemoteURL(src);
  let inner: string;
  switch (e.kind) {
    case 'image':
      // The wrapper carries the source (`data-er`), not the image.
      inner = imageHTML(src, e.title ?? null, alt, {}, '');
      break;
    case 'youtube':
      inner = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(e.id ?? '')}" allowfullscreen frameborder="0"></iframe>`;
      break;
    case 'vimeo':
      inner = `<iframe src="https://player.vimeo.com/video/${encodeURIComponent(e.id ?? '')}" allowfullscreen frameborder="0"></iframe>`;
      break;
    case 'video':
    case 'audio':
      // Remote media never loads by itself (WP0.6): a link card instead.
      inner = remote
        ? mediaLinkCard(e.kind === 'video' ? te.lp.remoteVideo : te.lp.remoteAudio, src, alt)
        : `<${e.kind} src="${escapeHTML(src)}" controls preload="metadata"${e.title ? ` title="${escapeHTML(e.title)}"` : ''}${alt ? ` aria-label="${escapeHTML(alt)}"` : ''}></${e.kind}>`;
      break;
    case 'pdf':
      // No inline PDF viewer: frame-src stays YouTube/Vimeo only and a
      // sandboxed frame cannot run the browser's PDF viewer. A sized
      // card that opens the file in a new tab.
      inner = `<a class="md-embed-file" href="${escapeHTML(src)}" ${EXTERNAL}><span class="md-embed-file-kind">PDF</span>`
        + `<span class="md-embed-file-name">${escapeHTML(alt || fileName(src))}</span><span class="md-embed-file-open">${escapeHTML(te.md.open)}</span></a>`;
      break;
    case 'note': {
      const w = e.wiki!;
      const label = wikiLabel(w);
      return `<div class="${cls}"${data}${wikiAttrs(w)}><span class="md-embed-note-card"><span class="md-embed-note-icon" aria-hidden="true">↪</span>`
        + `<span class="md-embed-note-title">${escapeHTML(label)}</span></span></div>`;
    }
  }
  return `<div class="${cls}"${data}>${inner}</div>`;
}

function mediaLinkCard(label: string, src: string, alt: string): string {
  let host = '';
  try {
    host = new URL(src, 'https://x.invalid').host;
  } catch {
    /* keep empty */
  }
  return `<a class="md-embed-link" href="${escapeHTML(src)}" ${EXTERNAL}><span class="md-embed-link-label">${label}</span>`
    + (host ? `<span class="md-embed-link-host">${escapeHTML(host)}</span>` : '')
    + (alt ? `<span class="md-embed-link-alt">${escapeHTML(alt)}</span>` : '') + '</a>';
}

function fileName(src: string): string {
  const p = src.split(/[?#]/)[0];
  try {
    return decodeURIComponent(p.slice(p.lastIndexOf('/') + 1));
  } catch {
    return p.slice(p.lastIndexOf('/') + 1);
  }
}

function resolveRelativeURLs(html: string, base: string): string {
  return html.replace(/(\b(?:href|src)=")(?!https?:|data:|mailto:|#)([^"]+)"/g, (_m, p, ref) => {
    try {
      return `${p}${new URL(ref, base).toString()}"`;
    } catch {
      return `${p}${ref}"`;
    }
  });
}

/**
 * Whether the note body opens with a level-1 heading equal to `title`
 * (ignoring case, surrounding space, inline emphasis marks and closing
 * `#`s). The reader then skips its own title so it is not printed
 * twice.
 */
export function startsWithTitle(src: string, title: string): boolean {
  const want = normTitle(title);
  if (!want) return false;
  const first = src.replace(/^﻿/, '').split('\n').find((l) => l.trim() !== '');
  const m = first ? /^ {0,3}#[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/.exec(first) : null;
  return !!m && normTitle(m[1]) === want;
}

function normTitle(s: string): string {
  return s.replace(/[*_`~]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}
