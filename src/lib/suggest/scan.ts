// Facts about one note for the editor suggestions (SPEC-PARTE2 §13):
// tags (LFM §3.8, plus frontmatter `tags:`), frontmatter keys, ATX
// headings, block ids (`^id` at a line end) and the media files it
// embeds. A single line pass, fences skipped; pure.

import { fileKind } from '@lumi/lfm/embed-params';
import { hrefPath, joinPath } from '../link-resolve.ts';
import { lineWords, type WordCounts } from './words.ts';

/** The kind of a file by its path: a `?` or `#` there is part of the name. */
export const pathKind = (p: string): ReturnType<typeof fileKind> => fileKind(p.replace(/[?#]/g, '_'));

export interface NoteFacts {
  tags: string[];
  fmKeys: string[];
  headings: string[];
  blocks: string[];
  /** Book-relative media paths (as a `![[…]]` target would name them). */
  media: string[];
  /** Words already used (suggestions v2), spelling → count. */
  words: WordCounts;
}

export const EMPTY_FACTS: NoteFacts = Object.freeze({ tags: [], fmKeys: [], headings: [], blocks: [], media: [], words: new Map() }) as NoteFacts;

/** LFM §3.8 tag name (at least one non-digit). */
export const TAG_NAME = /^[\p{L}\p{N}_][\p{L}\p{N}_/-]*$/u;
const TAG_IN_LINE = /(^|[\s(])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu;
const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
const ATX = /^\s{0,3}#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
const BLOCK_ID = /(?:^|\s)\^([A-Za-z0-9-]+)\s*$/;
const FM_KEY = /^([A-Za-z_][\w-]*)\s*:(.*)$/;
const WIKI_EMBED = /!\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|[^\]\n]*)?\]\]/g;
const MD_IMAGE = /!\[(?:\\.|[^\]\\\n])*\]\((?:<((?:\\.|[^>\\\n])+)>|([^)\s<>]+))(?:\s+"[^"]*")?\)/g;
// Spans where `#x` is not a tag: code spans, wikilinks, link text +
// destination, autolinks and bare URLs.
const NOT_TAG_SPANS = /`[^`\n]*`|\[\[[^\]\n]*\]\]|\[[^\]\n]*\]\([^)\n]*\)|<[^>\n]*>|[a-z][a-z0-9+.-]*:\/\/\S+/gi;

export function isTagName(s: string): boolean {
  return TAG_NAME.test(s) && /\D/.test(s);
}

/** Tags of one line of prose (LFM §3.8). */
export function lineTags(line: string): string[] {
  if (!line.includes('#')) return [];
  const clean = line.replace(NOT_TAG_SPANS, (m) => ' '.repeat(m.length));
  const out: string[] = [];
  for (const m of clean.matchAll(TAG_IN_LINE)) if (isTagName(m[2])) out.push(m[2]);
  return out;
}

/** Index of the first line after a leading frontmatter block (0 = none). */
function frontmatterEnd(lines: readonly string[]): number {
  if (lines[0]?.trimEnd() !== '---') return 0;
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i].trimEnd();
    if (l === '---' || l === '...') return i + 1;
  }
  return 0;
}

function fmTagValues(rest: string): string[] {
  const v = rest.trim().replace(/^\[|\]$/g, '');
  if (!v) return [];
  return v.split(/[,\s]+/).map((t) => t.replace(/^["'#]+|["']+$/g, '')).filter(isTagName);
}

/**
 * Scan a note. `path` (book-relative) resolves relative markdown image
 * destinations to book paths. `skipLine` (0-based) is left out — the
 * line being typed, so a half-typed `#ta` never suggests itself.
 */
export function scanNote(text: string, path = '', skipLine = -1): NoteFacts {
  const lines = text.split('\n');
  const tags = new Set<string>();
  const fmKeys = new Set<string>();
  const headings: string[] = [];
  const blocks: string[] = [];
  const media = new Set<string>();
  const words: WordCounts = new Map();

  const fmEnd = frontmatterEnd(lines);
  let listKey: string | null = null;
  for (let i = 1; i < fmEnd - 1; i++) {
    if (i === skipLine) continue;
    const l = lines[i];
    const m = FM_KEY.exec(l);
    if (m) {
      fmKeys.add(m[1]);
      listKey = m[1].toLowerCase();
      if (listKey === 'tags' || listKey === 'tag') for (const t of fmTagValues(m[2])) tags.add(t);
      continue;
    }
    const item = /^\s*-\s+(.+)$/.exec(l);
    if (item && (listKey === 'tags' || listKey === 'tag')) for (const t of fmTagValues(item[1])) tags.add(t);
  }

  let fence: string | null = null;
  for (let i = fmEnd; i < lines.length; i++) {
    const l = lines[i];
    const f = FENCE.exec(l);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && l.trim() === f[1]) fence = null;
      continue;
    }
    if (f) {
      fence = f[1];
      continue;
    }
    if (i === skipLine) continue;
    lineWords(l, words);
    const h = ATX.exec(l);
    if (h) headings.push(h[1].trim());
    const b = BLOCK_ID.exec(l);
    if (b) blocks.push(b[1]);
    for (const t of lineTags(h ? h[1] : l)) tags.add(t);
    if (l.includes('![')) {
      for (const m of l.matchAll(WIKI_EMBED)) {
        const t = m[1].trim();
        if (fileKind(t)) media.add(t);
      }
      for (const m of l.matchAll(MD_IMAGE)) {
        const p = hrefPath(m[1] ?? m[2]);
        if (!pathKind(p) || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(p)) continue;
        media.add(joinPath(p.startsWith('/') ? '' : path.slice(0, Math.max(0, path.lastIndexOf('/'))), p));
      }
    }
  }
  return { tags: [...tags], fmKeys: [...fmKeys], headings, blocks, media: [...media], words };
}

/** Facts of a note served by `/content` (body without the frontmatter,
 *  which comes parsed). */
export function factsFromContent(body: string, frontmatter: Record<string, unknown> | null | undefined, path = ''): NoteFacts {
  const f = scanNote(body, path);
  if (!frontmatter || typeof frontmatter !== 'object') return f;
  const keys = Object.keys(frontmatter).filter((k) => /^[A-Za-z_][\w-]*$/.test(k));
  const tags = new Set(f.tags);
  for (const k of ['tags', 'tag']) {
    const v = frontmatter[k];
    const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,\s]+/) : [];
    for (const t of list) if (typeof t === 'string' && isTagName(t.replace(/^#/, ''))) tags.add(t.replace(/^#/, ''));
  }
  return { ...f, fmKeys: [...new Set([...keys, ...f.fmKeys])], tags: [...tags] };
}
