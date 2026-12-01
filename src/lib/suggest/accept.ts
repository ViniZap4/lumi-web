// Accepting a suggestion = ONE minimal ranged edit (CRDT client
// protocol: ranged ops only, never replace-all). The planned change
// drops the prefix and suffix the replaced text already shares with
// the insert, so `#pro` → `#project` inserts only `ject`.

export interface Change {
  from: number;
  to: number;
  insert: string;
}

/**
 * Minimal change turning `old` (the text at `from…from+old.length`)
 * into `insert`. Returns null when nothing changes. Never splits a
 * UTF-16 surrogate pair.
 */
export function minimalChange(old: string, from: number, insert: string): Change | null {
  if (old === insert) return null;
  let p = 0;
  const max = Math.min(old.length, insert.length);
  while (p < max && old.charCodeAt(p) === insert.charCodeAt(p)) p++;
  if (p > 0 && isHigh(old.charCodeAt(p - 1))) p--;
  let s = 0;
  while (s < max - p && old.charCodeAt(old.length - 1 - s) === insert.charCodeAt(insert.length - 1 - s)) s++;
  if (s > 0 && isLow(old.charCodeAt(old.length - s))) s--;
  return { from: from + p, to: from + old.length - s, insert: insert.slice(p, insert.length - s) };
}

function isHigh(c: number): boolean {
  return c >= 0xd800 && c <= 0xdbff;
}
function isLow(c: number): boolean {
  return c >= 0xdc00 && c <= 0xdfff;
}
