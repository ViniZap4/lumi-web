// Vim motions over a flat list, shared by the floating explorer (files
// and books levels) and Início (owner 2026-12-03: "vim motions
// everywhere on Início and the books level, same as the explorer").
//
// The keys themselves are parsed by lib/shell-keymap.ts (counts, gg/G,
// ⌃d/⌃u, /, n/N, h/l…); this module turns the resulting actions into a
// cursor and implements the `/` filter's matching and `n`/`N`. Pure.

import type { ShellAction } from './shell-keymap.ts';

/** Case- and accent-insensitive form used by every list filter
 *  ("citacoes" finds "Citações"). */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Does `text` match the filter `q` (blank matches everything)? */
export function matches(text: string, q: string): boolean {
  const f = fold(q.trim());
  return !f || fold(text).includes(f);
}

function clamp(i: number, n: number): number {
  return n <= 0 ? 0 : Math.max(0, Math.min(n - 1, i));
}

/** The cursor after a motion (`move` with its count, half page, page,
 *  top, bottom); null when `a` is not a motion. `page` = rows that fit. */
export function stepCursor(a: ShellAction, cur: number, len: number, page = 10): number | null {
  const p = Math.max(1, page);
  switch (a.kind) {
    case 'move': return clamp(cur + a.n, len);
    case 'halfPage': return clamp(cur + a.dir * Math.max(1, Math.ceil(p / 2)), len);
    case 'page': return clamp(cur + a.dir * p, len);
    case 'top': return 0;
    case 'bottom': return clamp(len - 1, len);
    default: return null;
  }
}

/** `n` / `N` (wrapping). With a filter on every shown row matches, so
 *  this walks the rows; with it cleared it jumps between rows matching
 *  the last query. Returns the new index, or null (nothing to find). */
export function nextMatch(labels: readonly string[], cur: number, dir: 1 | -1, filter: string, lastQuery: string): number | null {
  const n = labels.length;
  if (n === 0) return null;
  if (filter.trim()) return (((cur + dir) % n) + n) % n;
  if (!lastQuery.trim()) return null;
  for (let step = 1; step <= n; step++) {
    const i = (((cur + dir * step) % n) + n) % n;
    if (matches(labels[i], lastQuery)) return i;
  }
  return null;
}
