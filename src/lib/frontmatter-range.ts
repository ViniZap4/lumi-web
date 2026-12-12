// The one frontmatter rule of the panel body (SPEC-QUADRO-VIVO §11): where
// the block is and where the editable window starts. Dependency-free so
// the panel's Reading view does not pull CodeMirror in; live-frontmatter.ts
// re-exports it for the editor.

import type { Text } from '@codemirror/state';

/** Only the start is read: a frontmatter block is bounded. */
const HEAD = 64 * 1024;
const FM = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?=\r?\n|$)/;

/** The frontmatter block [0, to), its closing `---` included, not the
 *  line break after it; null without one. */
export function frontmatterRange(doc: Text | string): { from: number; to: number } | null {
  const head = typeof doc === 'string' ? doc.slice(0, HEAD) : doc.sliceString(0, Math.min(doc.length, HEAD));
  const m = FM.exec(head);
  return m ? { from: 0, to: m[0].length } : null;
}

/** Where the body starts: after the frontmatter and its line break. */
export function bodyStart(text: string): number {
  const h = frontmatterRange(text);
  if (!h) return 0;
  return text.startsWith('\r\n', h.to) ? h.to + 2 : text.startsWith('\n', h.to) ? h.to + 1 : h.to;
}
