// One link resolver for every surface (reader, Live Preview, split
// preview, hover card, transclusion, gf/Enter, ⌘-click, Kanban cards,
// canvas nodes, attachments). Obsidian's "shortest path" links: a link
// names a file by the shortest path that is unique in the book, so
// `[[Texto e citações]]` written in the root note finds
// `Formatação/Texto e citações.md`.
//
// Order (ATTACHMENTS.md "Resolution", the same for notes and files):
//   1. relative to the linking note's folder;
//   2. from the book root;
//   3. unique path suffix anywhere in the book (`[[nota]]` matches
//      `a/b/nota.md`, `[[b/nota]]` matches `a/b/nota.md`).
// Every stage is tried case-sensitively first, then case-insensitively.
// Comparison is on NFC (macOS file systems hand out NFD names; typed
// text is NFC). An ambiguous suffix match prefers the candidate sharing
// the most leading folders with the linking note, then the fewest path
// segments, then the first path by code unit, so every client picks the
// same file.
// A target without an extension tries `.md` then `.canvas`.
//
// Targets are percent-decoded once when they carry a valid `%XX`
// escape (markdown destinations are written encoded: `Texto%20e.md`).
// Pure and DOM-free.

export interface PathItem {
  path: string;
}

const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;

const nfc = (s: string): string => s.normalize('NFC');

/** Percent-decode once when the text holds a valid escape; else as is. */
export function decodeTarget(raw: string): string {
  const s = raw ?? '';
  if (!/%[0-9a-f]{2}/i.test(s)) return s;
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** `a/./b/../c` → `a/c`; `..` above the root is clamped; `\` → `/`. */
export function joinPath(dir: string, rel: string): string {
  const parts = dir ? dir.split('/').filter(Boolean) : [];
  for (const seg of rel.replace(/\\/g, '/').split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

function dirOfPath(p: string): string {
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
}

const cleanPath = (p: string): string => nfc(joinPath('', p ?? ''));

export interface ResolveOpts {
  /** Extensions tried, in order, when the target has none (default `.md`, `.canvas`). */
  exts?: readonly string[];
}

const NOTE_EXTS = ['.md', '.canvas'] as const;

/** The target as written, cleaned: no `<>`, no fragment/alias (`#`
 *  is cut before decoding, so an encoded `%23` stays in the name). */
export function linkTargetPath(raw: string): string {
  let t = (raw ?? '').trim().replace(/^<|>$/g, '');
  const bar = t.indexOf('|');
  if (bar >= 0) t = t.slice(0, bar);
  const hash = t.indexOf('#');
  if (hash >= 0) t = t.slice(0, hash);
  return t.trim();
}

/** Display form of a link target: decoded, NFC. */
export function displayTarget(raw: string): string {
  return nfc(decodeTarget(linkTargetPath(raw)));
}

/**
 * Resolve `target` (a wikilink name or a relative markdown destination,
 * fragment and alias already stripped or not) written in the file at
 * `fromPath` against `items`. null when nothing matches or the target
 * is external / empty.
 */
export function resolveLinkPath<T extends PathItem>(items: readonly T[], fromPath: string, target: string, opts: ResolveOpts = {}): T | null {
  return resolveLinkDetail(items, fromPath, target, opts).item;
}

export interface ResolveDetail<T> {
  item: T | null;
  /** Every file that matched at the winning tier (sorted, the pick
   *  first). More than one = an ambiguous wikilink (links contract §1). */
  candidates: T[];
}

/** resolveLinkPath plus the candidates of the winning tier. */
export function resolveLinkDetail<T extends PathItem>(items: readonly T[], fromPath: string, target: string, opts: ResolveOpts = {}): ResolveDetail<T> {
  const raw = linkTargetPath(target);
  const dec = decodeTarget(raw);
  // Decoded first (markdown destinations are written encoded), then as
  // written (a file really named `50%25.md`).
  const a = resolveOne(items, fromPath, dec, opts);
  if (a.item || dec === raw) return a;
  return resolveOne(items, fromPath, raw, opts);
}

/** A path as it is written in a markdown destination (SPEC-OPS §7.8
 *  "Escaping"): a `#` or `?` would cut it, a `%XX` would be decoded, a
 *  backtick can start code and a `|` ends a table cell, so when it holds one,
 *  or replaces a destination that was encoded, every `%`, `#`, `?`, `|` and
 *  backtick is escaped. Any other
 *  path stays (`100%.png` too), but for the `./` of notScheme. */
export function escapeDestPath(p: string, wasEncoded = false): string {
  return notScheme(wasEncoded || /[#?`|]|%[0-9a-f]{2}/i.test(p) ? p.replace(/[%#?`|]/g, (c) => encodeURIComponent(c)) : p);
}

/** `./` before a relative path whose first segment reads as a URL scheme
 *  (`foto:1.png`). `%3A` would not do: readers look after decoding too. */
export const notScheme = (p: string): string => (SCHEME_RE.test(p) ? './' + p : p);

/** The backticks of a fragment as `%60` (a heading may hold code), so that
 *  decoding gives the heading back. */
export function escapeFragTicks(f: string): string {
  if (!f.includes('`')) return f;
  return (decodeTarget(f) === f ? f.replaceAll('%', '%25') : f).replaceAll('`', '%60');
}

/** A markdown destination without its `<…>` and CommonMark backslash
 *  escapes (`<a\>b.md>` → `a>b.md`). */
export function hrefText(href: string): string {
  let h = (href ?? '').trim();
  if (h.startsWith('<') && h.endsWith('>')) h = h.slice(1, -1);
  return h.replace(/\\([!-/:-@[-`{-~])/g, '$1');
}

/** The path a markdown destination names, decoded: no `?query`, no `#…`. */
export const hrefPath = (href: string): string => decodeTarget(hrefText(href).replace(/[?#].*$/, ''));

/**
 * A MARKDOWN link destination (links contract §1): exact, no search.
 * Relative to the linking note's folder; a leading `/` is the book
 * root. Case-sensitive first, then -insensitive; an extension-less
 * destination tries `.md` / `.canvas`. `<…>`, `?query` and `#fragment`
 * are cut before decoding.
 */
export function resolveMarkdownHref<T extends PathItem>(items: readonly T[], fromPath: string, href: string, opts: ResolveOpts = {}): T | null {
  const h = hrefText(href).replace(/[?#].*$/, '');
  if (!h) return null;
  const dec = decodeTarget(h);
  const exact = { ...opts, exact: true };
  return resolveOne(items, fromPath, dec, exact).item ?? (dec !== h ? resolveOne(items, fromPath, h, exact).item : null);
}

const NONE = { item: null, candidates: [] };

function resolveOne<T extends PathItem>(items: readonly T[], fromPath: string, t: string, opts: ResolveOpts & { exact?: boolean }): ResolveDetail<T> {
  if (!t || t.startsWith('//') || SCHEME_RE.test(t)) return NONE;
  if (/[\u0000-\u001f\u007f]/.test(t)) return NONE;
  const rooted = t.startsWith('/');
  // `./x`, `../x`: explicitly relative, never searched elsewhere.
  // Markdown destinations (`exact`) are always explicit.
  const explicit = opts.exact || /^\.\.?(\/|$)/.test(t) || /(^|\/)\.\.(\/|$)/.test(t);
  const exts = opts.exts ?? NOTE_EXTS;
  const hasExt = /\.[A-Za-z0-9]{1,8}$/.test(t.slice(t.lastIndexOf('/') + 1));
  // `[[Mapa.canvas]]` / `x.png` as written; `[[nota]]` tries the note
  // extensions. A dotted name (`v1.2 plano`) also tries them.
  const names = (p: string): string[] => (hasExt ? [p, ...exts.map((e) => p + e)] : exts.map((e) => p + e));

  const index = indexOf(items);
  const fromDir = dirOfPath(cleanPath(fromPath ?? ''));
  const rel = rooted ? null : nfc(joinPath(fromDir, t));
  const root = nfc(joinPath('', t));
  if (!root) return NONE;

  for (const ci of [false, true]) {
    const get = (p: string) => (ci ? index.lower.get(p.toLowerCase()) : index.exact.get(p));
    // 1. relative to the note's folder.
    if (rel) for (const p of names(rel)) {
      const hit = get(p);
      if (hit) return { item: hit, candidates: [hit] };
    }
    // 2. from the book root (`/x`; a wikilink's second chance).
    if (!explicit || rooted) for (const p of names(root)) {
      const hit = get(p);
      if (hit) return { item: hit, candidates: [hit] };
    }
  }
  if (rooted || explicit) return NONE;
  // 3. unique path suffix (shortest-path links), exact case first.
  for (const ci of [false, true]) {
    const want = names(root).map((p) => (ci ? p.toLowerCase() : p));
    const found: Array<{ item: T; path: string }> = [];
    for (const e of index.all) {
      const p = ci ? e.lower : e.path;
      if (want.some((w) => p === w || p.endsWith('/' + w))) found.push({ item: e.item, path: e.path });
    }
    if (found.length === 1) return { item: found[0].item, candidates: [found[0].item] };
    if (found.length > 1) {
      const sorted = sortAmbiguous(found, fromDir, want, ci);
      return { item: sorted[0], candidates: sorted };
    }
  }
  return NONE;
}

/** Deterministic order of several suffix matches (see the header). */
function sortAmbiguous<T>(found: Array<{ item: T; path: string }>, fromDir: string, want: string[], ci: boolean): T[] {
  const extRank = (p: string) => {
    const q = ci ? p.toLowerCase() : p;
    const i = want.findIndex((w) => q === w || q.endsWith('/' + w));
    return i < 0 ? want.length : i;
  };
  // Folders shared with the linking note (more = nearer, ranks first).
  const from = fromDir ? fromDir.split('/') : [];
  const near = (p: string) => {
    const d = p.split('/').slice(0, -1);
    let k = 0;
    while (k < d.length && k < from.length && d[k] === from[k]) k++;
    return -k;
  };
  const segs = (p: string) => p.split('/').length;
  found.sort((a, b) => extRank(a.path) - extRank(b.path) || near(a.path) - near(b.path) || segs(a.path) - segs(b.path) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return found.map((f) => f.item);
}

interface PathIndex<T> {
  /** Raw paths at build time: a cheap staleness check (lists mutate in place). */
  raw: string[];
  exact: Map<string, T>;
  lower: Map<string, T>;
  all: Array<{ item: T; path: string; lower: string }>;
}

const cache = new WeakMap<readonly PathItem[], PathIndex<PathItem>>();

function indexOf<T extends PathItem>(items: readonly T[]): PathIndex<T> {
  const hit = cache.get(items) as PathIndex<T> | undefined;
  if (hit && hit.raw.length === items.length && items.every((it, i) => it.path === hit.raw[i])) return hit;
  const idx: PathIndex<T> = { raw: items.map((it) => it.path), exact: new Map(), lower: new Map(), all: [] };
  for (const item of items) {
    const path = cleanPath(item.path);
    if (!path) continue;
    const lower = path.toLowerCase();
    if (!idx.exact.has(path)) idx.exact.set(path, item);
    if (!idx.lower.has(lower)) idx.lower.set(lower, item);
    idx.all.push({ item, path, lower });
  }
  cache.set(items, idx as PathIndex<PathItem>);
  return idx;
}
