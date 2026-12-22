// The lists of text waiting to be sent (Pendente comments, captures), as
// stored: one JSON list per key. What the storage refuses (full, blocked)
// stays in this tab (tab-text.ts), so closing it asks first
// (lib/editor-boot.ts); the two are one list to whoever reads.

import { tabText } from './tab-text.ts';

type Keyed = { key: string };

function parse<T extends Keyed>(raw: string | null | undefined): T[] {
  try {
    const v = JSON.parse(raw ?? '[]');
    return Array.isArray(v) ? (v as T[]).filter((p) => p && typeof p.key === 'string') : [];
  } catch {
    return [];
  }
}
function stored<T extends Keyed>(k: string): T[] {
  try {
    return parse<T>(localStorage.getItem(k));
  } catch {
    return [];
  }
}

/** By entry: another tab may have stored more since this one could not. */
export function readList<T extends Keyed>(k: string): T[] {
  const mine = parse<T>(tabText.get(k));
  const all = stored<T>(k);
  return [...all.map((p) => mine.find((m) => m.key === p.key) ?? p), ...mine.filter((m) => !all.some((p) => p.key === m.key))];
}

/** False: some of it is in this tab only. */
export function writeList<T extends Keyed>(k: string, list: readonly T[]): boolean {
  try {
    if (list.length) localStorage.setItem(k, JSON.stringify(list));
    else localStorage.removeItem(k);
    tabText.delete(k);
    return true;
  } catch {
    const all = stored<T>(k).map((p) => JSON.stringify(p));
    const mine = list.filter((p) => !all.includes(JSON.stringify(p)));
    if (mine.length) tabText.set(k, JSON.stringify(mine));
    else tabText.delete(k);
    return !mine.length;
  }
}

/** Every key with a list, stored or in this tab only. */
export function listKeys(prefix: string): string[] {
  const out = new Set(tabText.keys());
  try {
    for (let i = 0; i < localStorage.length; i++) out.add(localStorage.key(i) ?? '');
  } catch {
    /* storage unavailable */
  }
  return [...out].filter((k) => k.startsWith(prefix));
}
