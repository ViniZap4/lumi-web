// What a preview card shows of a note (SPEC-PARTE2 §4), lazy with the card.
//
// `previewExcerpt` cuts the note to its first ~40 lines without
// leaving a code fence open; the card renders the excerpt through the
// shared renderer (lib/markdown.ts: marked + DOMPurify), never raw.

import { relTime } from './reltime.ts';
import { stripFrontmatter } from '@lumi/lfm/frontmatter';

export const EXCERPT_LINES = 40;

/**
 * The first `lines` lines of a note body (frontmatter dropped, leading
 * blank lines skipped). A fence left open at the cut is closed so the
 * rest of the card does not turn into code.
 */
export function previewExcerpt(body: string, lines = EXCERPT_LINES): { text: string; truncated: boolean } {
  const all = stripFrontmatter(body ?? '').replace(/^\s*\n/, '').split('\n');
  const truncated = all.length > lines;
  const cut = all.slice(0, lines);
  let fence: string | null = null;
  for (const l of cut) {
    const m = /^\s{0,3}(`{3,}|~{3,})/.exec(l);
    if (!m) continue;
    if (fence == null) fence = m[1];
    else if (m[1][0] === fence[0] && m[1].length >= fence.length) fence = null;
  }
  if (fence) cut.push(fence);
  return { text: cut.join('\n').trimEnd(), truncated };
}

/** Relative "updated" label in pt-BR (`agora`, `há 5 min`, `há 3 dias`, `1 jan`). */
export function updatedLabel(iso: string | null | undefined, now: number = Date.now()): string {
  return relTime(iso, now);
}
