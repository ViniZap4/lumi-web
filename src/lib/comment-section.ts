// The comments section of a note (docs/SPEC-QUADRO-VIVO.md §10.1 section
// rule, §10.5): the first heading folded to `comentarios` / `comments`
// (or the book's `comments.heading`), outside fences and frontmatter, up
// to the next heading of the same or a higher level. The one rule for
// every caller: `comment.add` writes into it (ops/comments.ts), Reading,
// Live and the panel hide it (the conversation line shows it), Source
// shows the file as it is. A port of lumi-spec `CommentSectionLines`,
// held to `vectors/quadro/comments.json` `section`. Pure; no DOM.

/** The default heading (book setting `comments.heading`). */
export const COMMENTS_HEADING = 'Comentários';

const fold = (s: string): string => s.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const HEAD = /^(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/s;
const FM_OPEN = /^---[ \t]*$/;
const FM_CLOSE = /^(?:---|\.\.\.)[ \t]*$/;

/** The lines as the planners split them: a final EOL ends the last line
 *  (no empty line after it), `\r` before `\n` is not content. */
export function noteLines(text: string): string[] {
  const out = text.split('\n');
  if (out.length > 1 && out[out.length - 1] === '') out.pop();
  if (text === '') return [];
  return out.map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l));
}

/** 0-based lines `[start, end)` of the section (heading line, first line
 *  after it), or null. `heading`: the book's (`''` = the default). */
export function commentSectionLines(text: string, heading = ''): { start: number; end: number } | null {
  const ls = noteLines(text);
  const want = new Set(['comentarios', 'comments', fold(heading.trim() || COMMENTS_HEADING)]);
  let i = 0;
  if (ls.length && FM_OPEN.test(ls[0])) {
    const close = ls.findIndex((l, k) => k > 0 && FM_CLOSE.test(l));
    if (close > 0) i = close + 1;
  }
  let fence = '';
  let start = -1;
  let level = 0;
  for (; i < ls.length; i++) {
    const trim = ls[i].replace(/^[ \t]+/, '');
    if (fence) {
      if (trim.startsWith(fence)) fence = '';
      continue;
    }
    if (trim.startsWith('```') || trim.startsWith('~~~')) {
      fence = trim.slice(0, 3);
      continue;
    }
    const m = HEAD.exec(ls[i]);
    if (!m) continue;
    if (start >= 0 && m[1].length <= level) return { start, end: i };
    if (start < 0 && want.has(fold(m[2]))) {
      start = i;
      level = m[1].length;
    }
  }
  return start >= 0 ? { start, end: ls.length } : null;
}

/** The text with the section's lines blanked to spaces of the same
 *  length (a whitespace-only line is blank markdown), so line numbers and
 *  character offsets still map to the file. Unchanged when there is none. */
export function hideCommentSection(text: string, heading = ''): string {
  if (!/#/.test(text)) return text;
  const s = commentSectionLines(text, heading);
  if (!s) return text;
  const lines = text.split('\n');
  for (let i = s.start; i < s.end; i++) lines[i] = lines[i].replace(/[^\r]/g, ' ');
  return lines.join('\n');
}
