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
  const raw = linkTargetPath(target);
  const dec = decodeTarget(raw);
  // Decoded first (markdown destinations are written encoded), then as
  // written (a file really named `50%25.md`).
  return resolveOne(items, fromPath, dec, opts) ?? (dec !== raw ? resolveOne(items, fromPath, raw, opts) : null);
}

function resolveOne<T extends PathItem>(items: readonly T[], fromPath: string, t: string, opts: ResolveOpts): T | null {
  if (!t || t.startsWith('//') || SCHEME_RE.test(t)) return null;
  if (/[\u0000-\u001f\u007f]/.test(t)) return null;
  const rooted = t.startsWith('/');
  // `./x`, `../x`: explicitly relative, never searched elsewhere.
  const explicit = /^\.\.?(\/|$)/.test(t) || /(^|\/)\.\.(\/|$)/.test(t);
  const exts = opts.exts ?? NOTE_EXTS;
  const hasExt = /\.[A-Za-z0-9]{1,8}$/.test(t.slice(t.lastIndexOf('/') + 1));
  // `[[Mapa.canvas]]` / `x.png` as written; `[[nota]]` tries the note
  // extensions. A dotted name (`v1.2 plano`) also tries them.
  const names = (p: string): string[] => (hasExt ? [p, ...exts.map((e) => p + e)] : exts.map((e) => p + e));

  const index = indexOf(items);
  const fromDir = dirOfPath(cleanPath(fromPath ?? ''));
  const rel = rooted ? null : nfc(joinPath(fromDir, t));
  const root = nfc(joinPath('', t));
  if (!root) return null;

  for (const ci of [false, true]) {
    const get = (p: string) => (ci ? index.lower.get(p.toLowerCase()) : index.exact.get(p));
    // 1. relative to the note's folder.
    if (rel) for (const p of names(rel)) {
      const hit = get(p);
      if (hit) return hit;
    }
    // 2. from the book root.
    if (!explicit) for (const p of names(root)) {
      const hit = get(p);
      if (hit) return hit;
    }
  }
  if (rooted || explicit) return null;
  // 3. unique path suffix (shortest-path links), exact case first.
  for (const ci of [false, true]) {
    const want = names(root).map((p) => (ci ? p.toLowerCase() : p));
    const found: Array<{ item: T; path: string }> = [];
    for (const e of index.all) {
      const p = ci ? e.lower : e.path;
      if (want.some((w) => p === w || p.endsWith('/' + w))) found.push({ item: e.item, path: e.path });
    }
    if (found.length === 1) return found[0].item;
    if (found.length > 1) return pickAmbiguous(found, fromDir, want, ci);
  }
  return null;
}

/** Deterministic pick among several suffix matches (see the header). */
function pickAmbiguous<T>(found: Array<{ item: T; path: string }>, fromDir: string, want: string[], ci: boolean): T {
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
  return found[0].item;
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
