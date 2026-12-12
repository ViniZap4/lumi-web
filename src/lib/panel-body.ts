// The floating panel's body helpers (SPEC-QUADRO-VIVO §11, LUMI-271/272):
// "the panel IS the note". The body renders interactive (task toggles,
// status picker, due chips) without its title line and without the
// comments section (the conversation line shows it, §10.5).
// Blanking keeps the line numbers, so a rendered task maps back to the
// full text by its line. Pure; no DOM, no Svelte.

import { taskMarkerInfo } from './markdown.ts';
import { commentSectionLines, hideCommentSection } from './comment-section.ts';

/** The body the panel renders: the leading `# title` line and the
 *  comments section (comment-section.ts, the book's `heading`) blanked;
 *  a comment callout outside the section renders in place. Same lines
 *  and offsets as `body`. */
export function panelBodySource(body: string, heading = ''): string {
  const lines = hideCommentSection(body, heading).split('\n');
  const first = lines.findIndex((l) => l.trim() !== '');
  if (first >= 0 && /^#\s/.test(lines[first].trimStart())) lines[first] = lines[first].replace(/[^\r]/g, ' ');
  return lines.join('\n');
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

/** Where the panel's in-place editor stops (SPEC-QUADRO-VIVO §11): before
 *  the comments section when it is the tail of the note (it is written
 *  through `comment.*` only). The offset just after the last prose line
 *  before it; `body.length` when there is none or prose follows it. */
export function bodyEditEnd(body: string, heading = ''): number {
  const s = commentSectionLines(body, heading);
  const lines = body.split('\n');
  if (!s || lines.slice(s.end).some((l) => l.trim() !== '')) return body.length;
  let i = s.start - 1;
  while (i >= 0 && lines[i].trim() === '') i--;
  let off = 0;
  for (let k = 0; k <= i; k++) off += lines[k].length + 1;
  return Math.max(0, off - 1);
}
