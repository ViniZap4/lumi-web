// How lumi WRITES a link to a note (links contract §2). Every surface
// that generates a link goes through here: the `[[` picker, the heading
// / block pickers, `Space y h` / `Space y b` / `:copylink`, a note
// dragged into the editor, canvas quick links, Kanban card promotion.
//
//   markdown (default)  [Label](<relative/path.md#Fragment>)
//     - path relative to the LINKING note's folder (`../` allowed),
//       `.md` kept; wrapped in `<…>` when it holds a space or a paren,
//       else bare;
//     - fragment = heading text as written, or `^id`;
//     - label = alias, else the heading text (heading links), else the
//       note title (frontmatter title or file stem).
//   wiki                [[shortest/unambiguous#Fragment|alias]]
//     - the shortest path suffix that resolves to the note with no
//       other candidate (link-resolve.ts), like Obsidian.
//   transclusion        ![[full/path#Fragment]] (always, both modes:
//                       markdown has no equivalent; the full path is
//                       unambiguous and Obsidian-compatible).
//   attachment          ![name](<relative/file.png>) (always, whatever
//                       the format: LUMI-337); an `![[file.png]]`
//                       already in a note is read as it is.
//
// Pure and DOM-free.

import { escapeDestPath, escapeFragTicks, joinPath, resolveLinkDetail, type PathItem } from './link-resolve.ts';

export type LinkFormat = 'markdown' | 'wiki';

export interface LinkNote {
  path: string;
  title?: string | null;
}

export interface LinkSpec {
  /** Heading text (nested `A#B` allowed) or `^id`. */
  fragment?: string;
  /** Explicit label (markdown) / alias (wiki). */
  alias?: string;
}

const clean = (p: string): string => joinPath('', (p ?? '').normalize('NFC'));
const dirOf = (p: string): string => {
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
};
const stemOf = (p: string): string => p.slice(p.lastIndexOf('/') + 1).replace(/\.md$/i, '');

/** Path of `to` relative to the folder holding `from` (both book paths). */
export function relativePath(from: string, to: string): string {
  const fromDir = dirOf(clean(from)).split('/').filter(Boolean);
  const toParts = clean(to).split('/').filter(Boolean);
  let i = 0;
  while (i < fromDir.length && i < toParts.length - 1 && fromDir[i] === toParts[i]) i++;
  return [...Array<string>(fromDir.length - i).fill('..'), ...toParts.slice(i)].join('/');
}

/** A markdown destination (vectors/links README "Generation"): only a
 *  `% # ?` or backtick that would change it is percent-encoded; `<…>` when it holds a space, a paren, `<`, `>` or a
 *  tab (then `\ < >` are backslash-escaped), else bare (`\` doubled). */
export function markdownDestination(path: string, fragment?: string): string {
  const f = (fragment ?? '').trim().replace(/[\r\n]+/g, ' ');
  const d = escapeDestPath(path) + (f ? '#' + escapeFragTicks(f) : '');
  if (/[ ()<>\t]/.test(d) || d === '') return '<' + d.replace(/[\\<>]/g, (c) => '\\' + c) + '>';
  return d.replaceAll('\\', '\\\\');
}

/** Escape link text so `]`/`[`/`\` cannot end the label early, nor a
 *  backtick pair with one in the path or further on. */
export function escapeLabel(s: string): string {
  return s.replace(/[\\[\]`]/g, '\\$&').replace(/[\r\n]/g, ' ');
}

/** Heading text of a fragment (the last level of `A#B`); '' for `^id`. */
function headingOf(fragment?: string): string {
  const f = (fragment ?? '').trim();
  if (!f || f.startsWith('^')) return '';
  return f.slice(f.lastIndexOf('#') + 1).trim();
}

/** Contract §2 label: alias, else heading text, else the note title. */
export function linkLabel(to: LinkNote, spec: LinkSpec = {}): string {
  return spec.alias?.trim() || headingOf(spec.fragment) || to.title?.trim() || stemOf(clean(to.path));
}

/** `[Label](<relative/path.md#Fragment>)` from the note at `fromPath`. */
export function markdownNoteLink(fromPath: string, to: LinkNote, spec: LinkSpec = {}): string {
  return `[${escapeLabel(linkLabel(to, spec))}](${markdownDestination(relativePath(fromPath, to.path), spec.fragment)})`;
}

/** `![name](<../attachments/file.png>)`: the file at book path `path`,
 *  written in the note at `from` (not known: from the book's root). The
 *  Mac app writes the same text (LinkWriter.attachment). */
export function attachmentLink(from: string | null, path: string): string {
  const dest = from ? relativePath(from, path) : '/' + clean(path);
  // A `|` in the text starts the size and alignment.
  const name = path.slice(path.lastIndexOf('/') + 1).replaceAll('|', ' ');
  return `![${escapeLabel(name)}](${markdownDestination(dest)})`;
}

/** A wikilink name: the path without `.md` (other extensions stay). */
export function wikiPathName(path: string): string {
  return clean(path).replace(/\.md$/i, '');
}

/**
 * The shortest wikilink name of `toPath` that resolves, from `fromPath`,
 * to exactly that note with no other candidate: the file name when
 * unique, else the shortest unique path suffix, else the full path
 * (rooted with `/` when even that would land elsewhere).
 */
export function shortestWikiName(items: readonly PathItem[], fromPath: string, toPath: string): string {
  const want = clean(toPath);
  const full = wikiPathName(want);
  const segs = full.split('/');
  for (let k = 1; k <= segs.length; k++) {
    const name = segs.slice(segs.length - k).join('/');
    const r = resolveLinkDetail(items, fromPath, name);
    if (r.item && clean(r.item.path) === want && r.candidates.length <= 1) return name;
  }
  return '/' + full;
}

/** `[[name#Fragment|alias]]` (wiki mode). */
export function wikiNoteLink(items: readonly PathItem[], fromPath: string, to: LinkNote, spec: LinkSpec = {}): string {
  const name = shortestWikiName(items, fromPath, to.path);
  const f = (spec.fragment ?? '').trim();
  const a = spec.alias?.trim();
  return `[[${name}${f ? '#' + f : ''}${a && a !== name ? '|' + a : ''}]]`;
}

/** A link in the chosen format. */
export function noteLink(format: LinkFormat, items: readonly PathItem[], fromPath: string, to: LinkNote, spec: LinkSpec = {}): string {
  return format === 'wiki' ? wikiNoteLink(items, fromPath, to, spec) : markdownNoteLink(fromPath, to, spec);
}

/** `![[full/path#Fragment]]` (params as `|…` after the fragment). */
export function transclusionLink(toPath: string, fragment?: string, params?: string): string {
  const f = (fragment ?? '').trim();
  return `![[${wikiPathName(toPath)}${f ? '#' + f : ''}${params ? '|' + params : ''}]]`;
}

/**
 * A root-anchored markdown link (`[L](</a/b.md#f>)`): what the copy
 * affordances put on the clipboard when the linking note is not known
 * yet. Pasting it into a note rewrites it relative to that note
 * (relativizePastedLink).
 */
export function rootedMarkdownLink(to: LinkNote, spec: LinkSpec = {}): string {
  return `[${escapeLabel(linkLabel(to, spec))}](${markdownDestination('/' + clean(to.path), spec.fragment)})`;
}

const ROOTED_RE = /^\[((?:[^\]\\\n]|\\.)*)\]\((<\/[^>\n]+>|\/[^\s()<>]+)\)$/;

/** A pasted single rooted markdown link → relative to `fromPath`; null
 *  when the text is anything else (or the target is not in `items`). */
export function relativizePastedLink(text: string, fromPath: string, items: readonly PathItem[]): string | null {
  const m = ROOTED_RE.exec((text ?? '').trim());
  if (!m) return null;
  const dest = m[2].replace(/^<|>$/g, '');
  const hash = dest.indexOf('#');
  let path = hash < 0 ? dest : dest.slice(0, hash);
  const frag = hash < 0 ? '' : dest.slice(hash + 1);
  try {
    path = decodeURIComponent(path);
  } catch {
    // keep as written
  }
  const p = clean(path);
  if (!items.some((it) => clean(it.path) === p)) return null;
  return `[${m[1]}](${markdownDestination(relativePath(fromPath, p), frag)})`;
}

export interface CopyTarget {
  path: string;
  title?: string | null;
}

/**
 * The text a copy-link affordance puts on the clipboard (links contract
 * §2). The linking note is not known yet, so the markdown form is
 * root-anchored (`[Título](</pasta/nota.md#Título>)`); pasting it into a
 * note rewrites it relative to that note (link-helper.ts). Embeds are
 * always the full-path `![[pasta/nota#Título]]`.
 */
export function copyLinkText(format: LinkFormat, notes: readonly { path: string }[], to: CopyTarget, fragment: string, embed = false): string {
  if (embed) return transclusionLink(to.path, fragment);
  if (format === 'wiki') return `[[${shortestWikiName(notes, '', to.path)}#${fragment}]]`;
  return rootedMarkdownLink(to, { fragment });
}

