// Embed size and alignment (LFM 1.1, docs/SPEC-LFM.md §3.14).
//
//   ![[foto.png|400|center]]     ![[aula.mp4|640x360|left]]
//   ![Diagrama|600|right](d.png) ![|560|center](https://youtu.be/abc)
//
// The trailing `|` fields of an embed are its *parameter run*: walking
// back from the last field, each field is taken while it is a size (W
// or WxH, px or %) not taken yet or an alignment not taken yet. What is
// left is the alias / alt, exactly as LFM 1.0 read it. `\|` never
// splits.
//
// Pure and DOM-free: shared by the renderer (markdown.ts), Live Preview
// (live-preview.ts), the embed editing UI and the ex commands. Edits
// are planned as one minimal ranged change over the parameter run only
// (CRDT client protocol: ranged ops, never replace-all).

export type Unit = 'px' | '%';
export interface Dim {
  value: number;
  unit: Unit;
}
export type Align = 'left' | 'center' | 'right';
export interface EmbedParams {
  width?: Dim;
  height?: Dim;
  align?: Align;
}
export type EmbedKind = 'image' | 'video' | 'audio' | 'pdf' | 'youtube' | 'vimeo' | 'note';

export const PX_MAX = 10000;
export const PCT_MAX = 100;

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp', 'heic', 'heif', 'tiff']);
const VIDEO_EXT = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv']);
const AUDIO_EXT = new Set(['mp3', 'wav', 'ogg', 'm4a', 'flac']);

const SIZE_RE = /^([0-9]+)(%?)(?:x([0-9]+)(%?))?$/;
const ALIGNS: readonly Align[] = ['left', 'center', 'right'];

function dim(digits: string, pct: string): Dim | undefined {
  // Long digit runs clamp too: compare by length before Number().
  const max = pct ? PCT_MAX : PX_MAX;
  const trimmed = digits.replace(/^0+/, '');
  const n = trimmed.length > 6 ? max : Number(trimmed || '0');
  if (n <= 0) return undefined;
  return { value: Math.min(n, max), unit: pct ? '%' : 'px' };
}

/** A size field (already trimmed), or null when it is not one. A zero
 *  side is a size that sets nothing. */
export function parseSize(field: string): { width?: Dim; height?: Dim } | null {
  const m = SIZE_RE.exec(field);
  if (!m) return null;
  const out: { width?: Dim; height?: Dim } = {};
  const w = dim(m[1], m[2]);
  if (w) out.width = w;
  if (m[3] !== undefined) {
    const h = dim(m[3], m[4]);
    if (h) out.height = h;
  }
  return out;
}

export function parseAlign(field: string): Align | null {
  const a = field.toLowerCase();
  return (ALIGNS as readonly string[]).includes(a) ? (a as Align) : null;
}

const trimField = (s: string) => s.replace(/^[ \t]+|[ \t]+$/g, '');

export interface Field {
  /** Raw text of the field (escapes kept). */
  text: string;
  /** Offset of the field in the split string. */
  from: number;
}

/** Split at every `|` whose preceding character is not a backslash;
 *  backslashes are not counted, so `\\|` does not split (SPEC-LFM §3.14). */
export function splitFields(s: string): Field[] {
  const out: Field[] = [];
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 124 /* | */ && s.charCodeAt(i - 1) !== 92 /* \ */) {
      out.push({ text: s.slice(start, i), from: start });
      start = i + 1;
    }
  }
  out.push({ text: s.slice(start), from: start });
  return out;
}

export interface ParamRun {
  params: EmbedParams;
  /** Number of leading fields that are not parameters (≥ 1). */
  keep: number;
  /** [from, to) of the run in the split string, including the `|` that
   *  starts it; from === to (= the string's end) when there is none. */
  from: number;
  to: number;
  /** Written text of the size field / alignment field (trimmed), if any. */
  sizeText?: string;
  alignText?: string;
}

/** Take the parameter run off the end of `fields` (the first field is
 *  never a parameter). `len` is the split string's length. */
export function takeParamRun(fields: readonly Field[], len: number): ParamRun {
  const params: EmbedParams = {};
  let sizeText: string | undefined;
  let alignText: string | undefined;
  let keep = fields.length;
  while (keep > 1) {
    const f = trimField(fields[keep - 1].text);
    if (sizeText === undefined) {
      const sz = parseSize(f);
      if (sz) {
        sizeText = f;
        if (sz.width) params.width = sz.width;
        if (sz.height) params.height = sz.height;
        keep--;
        continue;
      }
    }
    if (alignText === undefined) {
      const a = parseAlign(f);
      if (a) {
        alignText = f;
        params.align = a;
        keep--;
        continue;
      }
    }
    break;
  }
  const from = keep < fields.length ? fields[keep].from - 1 : len;
  const run: ParamRun = { params, keep, from, to: len };
  if (sizeText !== undefined) run.sizeText = sizeText;
  if (alignText !== undefined) run.alignText = alignText;
  return run;
}

/** `\|` → `|` (the only escape an embed field interprets itself). */
const unescapePipes = (s: string) => s.replace(/\\\|/g, '|');

export interface WikiEmbed {
  target: string;
  heading?: string;
  alias?: string;
  params: EmbedParams;
  run: ParamRun;
}

/** Parse the inside of `![[…]]`. null for an empty target (text). */
export function parseWikiEmbed(inner: string): WikiEmbed | null {
  const fields = splitFields(inner);
  const run = takeParamRun(fields, inner.length);
  const head = unescapePipes(fields[0].text);
  const hash = head.indexOf('#');
  const target = (hash >= 0 ? head.slice(0, hash) : head).trim();
  const h = hash >= 0 ? head.slice(hash + 1).trim() : '';
  // An empty target names the current note (`![[#Título]]`, LFM 1.2 §3.16);
  // without a heading it is not an embed.
  if (!target && !h) return null;
  const out: WikiEmbed = { target, params: run.params, run };
  if (h) out.heading = h;
  if (run.keep > 1) {
    const alias = unescapePipes(fields.slice(1, run.keep).map((f) => f.text).join('|')).trim();
    if (alias) out.alias = alias;
  }
  return out;
}

/** Parse the written description of `![text](dest)`: the alt source
 *  (markdown, escapes kept) before the parameter run, and the run. */
export function parseImageAlt(text: string): { alt: string; params: EmbedParams; run: ParamRun } {
  const fields = splitFields(text);
  const run = takeParamRun(fields, text.length);
  return { alt: text.slice(0, run.from), params: run.params, run };
}

function extOf(path: string): string {
  const p = path.split(/[?#]/)[0];
  const seg = p.slice(p.lastIndexOf('/') + 1);
  const dot = seg.lastIndexOf('.');
  return dot > 0 ? seg.slice(dot + 1).toLowerCase() : '';
}

/** The file kind an extension picks; null for none of them. */
export function fileKind(path: string): 'image' | 'video' | 'audio' | 'pdf' | null {
  const e = extOf(path);
  if (IMAGE_EXT.has(e)) return 'image';
  if (VIDEO_EXT.has(e)) return 'video';
  if (AUDIO_EXT.has(e)) return 'audio';
  if (e === 'pdf') return 'pdf';
  return null;
}

/** YouTube / Vimeo id of a URL (SPEC-LFM §3.11), or null. */
export function videoHost(raw: string): { kind: 'youtube' | 'vimeo'; id: string } | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.host === 'www.youtube.com' || u.host === 'youtube.com' || u.host === 'youtu.be') {
    let id = '';
    if (u.host === 'youtu.be') id = u.pathname.slice(1);
    else if (u.pathname.startsWith('/watch')) id = u.searchParams.get('v') ?? '';
    else if (u.pathname.startsWith('/embed/')) id = u.pathname.split('/')[2] ?? '';
    return id ? { kind: 'youtube', id } : null;
  }
  if (u.host === 'vimeo.com' || u.host === 'player.vimeo.com') {
    const parts = u.pathname.split('/').filter(Boolean);
    const id = (u.host === 'vimeo.com' ? parts[0] : parts[1]) ?? '';
    return id ? { kind: 'vimeo', id } : null;
  }
  return null;
}

/** Kind of a markdown image destination: YouTube/Vimeo, a media
 *  extension, else image (as in LFM 1.0). */
export function imageDestKind(href: string): EmbedKind {
  return videoHost(href)?.kind ?? fileKind(href) ?? 'image';
}

/** Kind of a `![[target]]` embed: a file extension, else a note. */
export function wikiKind(target: string): EmbedKind {
  return fileKind(target) ?? 'note';
}

/** Percent-encode like encodeURI, keeping existing %XX (SPEC-LFM §3.13). */
export function encodeHref(s: string): string {
  return s.split(/(%[0-9A-Fa-f]{2})/).map((p, i) => (i % 2 ? p : encodeURI(p))).join('');
}

/** Params an inline embed keeps (no alignment) and a kind keeps (audio:
 *  no height). */
export function paramsFor(kind: EmbedKind | 'inline', p: EmbedParams): EmbedParams {
  const out: EmbedParams = {};
  if (p.width) out.width = p.width;
  if (p.height && kind !== 'audio') out.height = p.height;
  if (p.align && kind !== 'inline') out.align = p.align;
  return out;
}

export function dimText(d: Dim): string {
  return `${d.value}${d.unit === '%' ? '%' : ''}`;
}

/** CSS length of a validated dimension, or null. Never trusts a string. */
export function cssLength(raw: string | null | undefined): string | null {
  const m = /^([0-9]{1,5})(px|%)$/.exec(raw ?? '');
  if (!m) return null;
  const n = Number(m[1]);
  if (n < 1 || n > (m[2] === '%' ? PCT_MAX : PX_MAX)) return null;
  return `${n}${m[2]}`;
}

/** `{value, unit}` → the `data-w` / `data-h` value (`400px`, `50%`). */
export function dimAttr(d: Dim): string {
  return `${d.value}${d.unit}`;
}

/** `400px` / `50%` → Dim (validated), else undefined. */
export function dimFromAttr(raw: string | null | undefined): Dim | undefined {
  const c = cssLength(raw);
  if (!c) return undefined;
  const pct = c.endsWith('%');
  return { value: Number(c.slice(0, pct ? -1 : -2)), unit: pct ? '%' : 'px' };
}
