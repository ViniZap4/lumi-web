// Keyboard reader for the split preview (Source + rendered preview).
//
// When the preview pane has focus it reads like the note reader / less:
// j/k (counts), d/u and Ctrl-d/Ctrl-u half pages, Space/b page, gg/G,
// (Ctrl-f stays the browser's find),
// heading jumps ({ } and [[ ]]), / find with n/N, f hint mode (links,
// checkboxes, copy buttons), Enter on a focused link, y copy, and
// q / Esc / e / i back to the editor. Ctrl-h/j/k/l and Ctrl-w are pane
// keys (lib/pane-nav.ts) and handled before this keymap.
//
// The keymap itself is in preview-keymap.ts and comes with the editor;
// SourceSplit runs the actions.

export type PreviewAction =
  | { kind: 'scroll'; unit: 'line' | 'half' | 'page'; n: number }
  | { kind: 'top' }
  | { kind: 'bottom' }
  | { kind: 'heading'; dir: 1 | -1; n: number }
  | { kind: 'find' }
  | { kind: 'findNext'; dir: 1 | -1 }
  | { kind: 'hints' }
  | { kind: 'open' }
  | { kind: 'yank' }
  /** q / Esc / e / i: back to the editor. */
  | { kind: 'back' }
  | { kind: 'help' }
  | { kind: 'command' }
  /** `K`: hover card for the focused link; `gf`: follow it here. */
  | { kind: 'hover' }
  | { kind: 'follow' }
  /** `-`: the floating explorer. */
  | { kind: 'floatExplorer' }
  | { kind: 'pending' };

/**
 * Scroll target for a heading jump: `tops` are the headings' offsets in
 * the scroller (ascending), `scrollTop` the current position. Jumps `n`
 * headings past the one at the top (a heading within `slack` px of the
 * top counts as "here"). null when there is none that way.
 */
export function headingTarget(tops: readonly number[], scrollTop: number, dir: 1 | -1, n = 1, slack = 4): number | null {
  if (tops.length === 0) return null;
  if (dir > 0) {
    const after = tops.filter((t) => t > scrollTop + slack);
    return after.length ? after[Math.min(after.length, n) - 1] : null;
  }
  const before = tops.filter((t) => t < scrollTop - slack);
  return before.length ? before[Math.max(0, before.length - n)] : null;
}

/** Match offsets of `q` in `text`; smartcase (case-insensitive unless
 *  the query has an uppercase letter), like vim with `smartcase`. */
export function findOffsets(text: string, q: string): number[] {
  if (!q) return [];
  const sensitive = /[A-Z]/.test(q);
  const hay = sensitive ? text : text.toLowerCase();
  const needle = sensitive ? q : q.toLowerCase();
  const out: number[] = [];
  let i = hay.indexOf(needle);
  while (i >= 0 && out.length < 5000) {
    out.push(i);
    i = hay.indexOf(needle, i + Math.max(1, needle.length));
  }
  return out;
}

/** Index of the first match at/after `from` (wrapping), stepping `dir`. */
export function nextMatchIndex(count: number, current: number, dir: 1 | -1): number {
  if (count <= 0) return -1;
  if (current < 0) return dir > 0 ? 0 : count - 1;
  return (current + dir + count) % count;
}

/** DOM ranges for every match of `q` in the text under `root` (matches
 *  may span inline elements: `foo **bar**`). */
export function findRanges(root: Node, q: string): Range[] {
  const doc = root.ownerDocument ?? (root as Document);
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  const nodes: Text[] = [];
  const starts: number[] = [];
  let text = '';
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text;
    // Skip text inside buttons (Copy / Wrap) and hidden UI.
    if (t.parentElement?.closest('button, [aria-hidden="true"]')) continue;
    nodes.push(t);
    starts.push(text.length);
    text += t.data;
  }
  const at = (off: number, end: boolean): [Text, number] => {
    // Last node whose start <= off (for an end offset, < off).
    let lo = 0;
    let hi = nodes.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (end ? starts[mid] < off : starts[mid] <= off) lo = mid;
      else hi = mid - 1;
    }
    return [nodes[lo], off - starts[lo]];
  };
  const out: Range[] = [];
  if (!nodes.length) return out;
  for (const off of findOffsets(text, q)) {
    const r = doc.createRange();
    const [sn, so] = at(off, false);
    const [en, eo] = at(off + q.length, true);
    r.setStart(sn, so);
    r.setEnd(en, eo);
    out.push(r);
  }
  return out;
}
