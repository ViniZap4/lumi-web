// The floating panel's body helpers (SPEC-QUADRO-VIVO §11, LUMI-271/272):
// "the panel IS the note". The body renders interactive (task toggles,
// status picker, due chips) without its title line and without the
// comment callouts (the panel shows those at the end, GitHub-style).
// Blanking keeps the line numbers, so a rendered task maps back to the
// full text by its line. Pure; no DOM, no Svelte.

import { taskMarkerInfo } from './markdown.ts';

/** Fold accents and case (heading names). */
function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

/** The body the panel renders: the leading `# title` line and the comment
 *  callouts (1-based inclusive line ranges) blanked, and a comments heading
 *  left empty by that blanked too. Same line count as `body`. */
export function panelBodySource(body: string, comments: readonly { line: number; end_line: number }[], heading = 'Comentários'): string {
  const lines = body.split('\n');
  const first = lines.findIndex((l) => l.trim() !== '');
  if (first >= 0 && /^#\s/.test(lines[first].trimStart())) lines[first] = '';
  for (const c of comments) for (let i = c.line - 1; i < c.end_line && i < lines.length; i++) if (i >= 0) lines[i] = '';
  const want = new Set(['comentarios', 'comments', fold(heading)]);
  for (let i = 0; i < lines.length; i++) {
    const m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(lines[i]);
    if (!m || !want.has(fold(m[2]))) continue;
    let empty = true;
    for (let j = i + 1; j < lines.length; j++) {
      const h = /^(#{1,6})\s/.exec(lines[j]);
      if (h && h[1].length <= m[1].length) break;
      if (lines[j].trim() !== '') {
        empty = false;
        break;
      }
    }
    if (empty) lines[i] = '';
  }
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
