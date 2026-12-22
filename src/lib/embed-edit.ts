// Embed edits (LFM 1.1 §3.14): locate embeds in a note and plan the
// minimal ranged change of a parameter run (CRDT client protocol:
// ranged ops, never replace-all). Kept out of @lumi/lfm/embed-params so the
// renderer's chunk carries only the parser.

import te from './i18n/catalog/editor.ts';
import { parseAlign, parseImageAlt, parseSize, parseWikiEmbed, imageDestKind, wikiKind, PX_MAX, type Align, type EmbedKind, type EmbedParams } from '@lumi/lfm/embed-params';


export interface EmbedSite {
  /** The whole embed `![[…]]` / `![…](…)` in the text. */
  from: number;
  to: number;
  raw: string;
  form: 'wiki' | 'md';
  kind: EmbedKind;
  params: EmbedParams;
  /** The parameter run in the text ([runFrom, runTo), empty when none:
   *  then runFrom is where a new run is inserted). */
  runFrom: number;
  runTo: number;
  sizeText?: string;
  alignText?: string;
}

const WIKI_EMBED_RE = /!\[\[([^[\]\n]+)\]\]/g;
// `![alt](dest "title")`: alt without unescaped `]`, one line.
const MD_IMAGE_RE = /!\[((?:\\.|[^\]\\\n])*)\]\(\s*(<(?:\\.|[^>\\\n])*>|[^\s()]+(?:\([^\s()]*\)[^\s()]*)*)(?:\s+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?\s*\)/g;

/** Offsets covered by fenced code blocks and inline code spans. */
function codeRanges(src: string): [number, number][] {
  const out: [number, number][] = [];
  const lines = src.split('\n');
  let off = 0;
  let fence: string | null = null;
  let fenceStart = 0;
  for (const l of lines) {
    const m = /^\s{0,3}(`{3,}|~{3,})/.exec(l);
    if (fence) {
      const c = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(l);
      if (c && c[1][0] === fence[0] && c[1].length >= fence.length) {
        out.push([fenceStart, off + l.length]);
        fence = null;
      }
    } else if (m) {
      fence = m[1];
      fenceStart = off;
    } else {
      // Code spans: a backtick run closed by the next run of equal length.
      let i = 0;
      while ((i = l.indexOf('`', i)) >= 0) {
        let n = i;
        while (l[n] === '`') n++;
        const run = l.slice(i, n);
        let j = n;
        let close = -1;
        while ((j = l.indexOf(run, j)) >= 0) {
          let k = j + run.length;
          if (l[j - 1] !== '`' && l[k] !== '`') {
            close = k;
            break;
          }
          while (l[k] === '`') k++;
          j = k;
        }
        if (close < 0) {
          i = n;
          continue;
        }
        out.push([off + i, off + close]);
        i = close;
      }
    }
    off += l.length + 1;
  }
  if (fence) out.push([fenceStart, src.length]);
  return out;
}

/** Every embed of `src` in document order, outside code. */
export function findEmbeds(src: string): EmbedSite[] {
  const code = codeRanges(src);
  const inCode = (a: number, b: number) => code.some(([x, y]) => a < y && b > x);
  const out: EmbedSite[] = [];
  for (const m of src.matchAll(WIKI_EMBED_RE)) {
    const from = m.index ?? 0;
    const to = from + m[0].length;
    if (inCode(from, to) || (from > 0 && src[from - 1] === '\\')) continue;
    const w = parseWikiEmbed(m[1]);
    if (!w) continue;
    const base = from + 3;
    const site: EmbedSite = {
      from, to, raw: m[0], form: 'wiki', kind: wikiKind(w.target), params: w.params,
      runFrom: base + w.run.from, runTo: base + w.run.to,
    };
    if (w.run.sizeText !== undefined) site.sizeText = w.run.sizeText;
    if (w.run.alignText !== undefined) site.alignText = w.run.alignText;
    out.push(site);
  }
  for (const m of src.matchAll(MD_IMAGE_RE)) {
    const from = m.index ?? 0;
    const to = from + m[0].length;
    if (inCode(from, to) || (from > 0 && src[from - 1] === '\\')) continue;
    // `![[x]](y)` is a wiki embed followed by text, never an image.
    if (m[1].startsWith('[')) continue;
    const a = parseImageAlt(m[1]);
    const dest = m[2].replace(/^<|>$/g, '');
    const base = from + 2;
    const site: EmbedSite = {
      from, to, raw: m[0], form: 'md', kind: imageDestKind(dest), params: a.params,
      runFrom: base + a.run.from, runTo: base + a.run.to,
    };
    if (a.run.sizeText !== undefined) site.sizeText = a.run.sizeText;
    if (a.run.alignText !== undefined) site.alignText = a.run.alignText;
    out.push(site);
  }
  return out.sort((x, y) => x.from - y.from);
}

/** The embed at `pos` (inside it or touching it), else the first one on
 *  the line holding `pos`. */
export function embedAt(src: string, pos: number): EmbedSite | null {
  const ls = src.lastIndexOf('\n', pos - 1) + 1;
  let le = src.indexOf('\n', pos);
  if (le < 0) le = src.length;
  const line = findEmbeds(src.slice(ls, le)).map((e) => shift(e, ls));
  return line.find((e) => pos >= e.from && pos <= e.to) ?? line[0] ?? null;
}

function shift(e: EmbedSite, by: number): EmbedSite {
  return { ...e, from: e.from + by, to: e.to + by, runFrom: e.runFrom + by, runTo: e.runTo + by };
}

/** What a gesture changes. `undefined` keeps the field as written;
 *  `null` removes it. A size is the written text (`400`, `640x360`,
 *  `50%`). */
export interface ParamPatch {
  size?: string | null;
  align?: Align | null;
}

export interface Change {
  from: number;
  to: number;
  insert: string;
}

/** Canonical run text for a site after `patch` (`|size|align`). */
export function runText(site: Pick<EmbedSite, 'sizeText' | 'alignText'>, patch: ParamPatch): string {
  const size = patch.size === undefined ? site.sizeText : patch.size ?? undefined;
  const align = patch.align === undefined ? site.alignText : patch.align ?? undefined;
  return (size ? `|${size}` : '') + (align ? `|${align}` : '');
}

/** The minimal change that rewrites `site`'s parameter run for `patch`
 *  (common prefix and suffix trimmed), or null when nothing changes. */
export function planParamChange(src: string, site: EmbedSite, patch: ParamPatch): Change | null {
  if (patch.size != null && !parseSize(patch.size)) return null;
  const old = src.slice(site.runFrom, site.runTo);
  const next = runText(site, patch);
  if (old === next) return null;
  let p = 0;
  const max = Math.min(old.length, next.length);
  while (p < max && old.charCodeAt(p) === next.charCodeAt(p)) p++;
  let s = 0;
  while (s < max - p && old.charCodeAt(old.length - 1 - s) === next.charCodeAt(next.length - 1 - s)) s++;
  return { from: site.runFrom + p, to: site.runTo - s, insert: next.slice(p, next.length - s) };
}

/** The change `patch` makes to the embed at `pos` (inside or touching
 *  it), else to the first embed on `pos`'s line. */
export function embedPatchAt(src: string, pos: number, patch: ParamPatch): Change | null {
  const site = embedAt(src, pos);
  return site ? planParamChange(src, site, patch) : null;
}

/** `:imgalign` argument → an alignment patch value (`null` = default). */
export function alignArg(arg: string): Align | null | undefined {
  const a = arg.trim().toLowerCase();
  if (a === 'none' || a === 'default' || a === 'padrao' || a === 'padrão') return null;
  return parseAlign(a) ?? undefined;
}

/** Plan a patch for the `occurrence`-th embed whose source is `raw`
 *  (document order, outside code). null when it is gone. */
export function planEmbedPatch(src: string, raw: string, occurrence: number, patch: ParamPatch): Change | null {
  const site = findEmbeds(src).filter((e) => e.raw === raw)[occurrence];
  return site ? planParamChange(src, site, patch) : null;
}

/** Size presets of the editing toolbar (px, or the measure). */
export const SIZE_PRESETS: readonly { id: string; label: string; size: string | null }[] = [
  { id: 's', get label() { return te.embed.small; }, size: '240' },
  { id: 'm', label: 'M', size: '400' },
  { id: 'l', get label() { return te.embed.large; }, size: '640' },
  { id: 'full', label: '100%', size: '100%' },
  { id: 'orig', get label() { return te.embed.original; }, size: null },
];

/** `:imgsize` argument → a size patch value (`null` = original), or
 *  undefined when it is not one. Presets s/m/l/full/orig by name too. */
export function sizeArg(arg: string): string | null | undefined {
  const a = arg.trim().toLowerCase();
  if (!a) return undefined;
  if (a === 'orig' || a === 'original' || a === 'none' || a === '0') return null;
  const preset = SIZE_PRESETS.find((p) => p.id === a || p.label.toLowerCase() === a);
  if (preset) return preset.size;
  return parseSize(a) ? a : undefined;
}

/** Snap a dragged width to 10 px, within [40, max]. */
export function snapWidth(px: number, max: number = PX_MAX): number {
  const s = Math.round(px / 10) * 10;
  return Math.max(40, Math.min(Math.min(max, PX_MAX), s));
}

/** Size text after a drag to `width` px: an existing px height scales
 *  with it (aspect kept); a % height is dropped. */
export function draggedSize(width: number, before: EmbedParams): string {
  const w = Math.max(1, Math.round(width));
  const h = before.height;
  if (h && h.unit === 'px' && before.width?.unit === 'px') {
    const nh = Math.max(1, Math.round((h.value * w) / before.width.value));
    return `${w}x${Math.min(nh, PX_MAX)}`;
  }
  if (h && h.unit === 'px' && !before.width) return `${w}x${h.value}`;
  return String(w);
}
