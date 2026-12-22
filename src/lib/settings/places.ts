// The settings search beyond the registry (LUMI-362, SPEC-SETTINGS §2.1):
// accounts, books and the tab names of each book, matched by name only.
// Everything comes from the lists already in memory: nothing here opens a
// book or asks a server. Pure; the caller says which books can open.
import { fold } from './ui.ts';

export interface PlaceAccount { key: string; username: string; name: string; server: string }
export interface PlaceBook { id: string; name: string; tabs: readonly string[] }
export interface Place {
  /** The entry of the settings list it leads to: `acct:<key>`,
   *  `book:<id>` or a section. */
  entry: string;
  /** The tab of the book; null is the tab used there last. */
  tab: string | null;
}

/** Drawn at once; the open book comes first, so what is cut is the far end. */
export const MAX_PLACES = 60;

/** Accounts, then books by name, then the tabs of each book. A tab needs a
 *  word of its own; the others may name the book ("tarefas receitas"). */
export function findPlaces(query: string, accounts: readonly PlaceAccount[], books: readonly PlaceBook[], tabLabel: (tab: string) => string): Place[] {
  const q = fold(query);
  if (!q) return [];
  const words = q.split(' ');
  const out: Place[] = [];
  for (const a of accounts) {
    const text = fold(`@${a.username} ${a.name} ${a.server}`);
    if (words.every((w) => text.includes(w))) out.push({ entry: 'acct:' + a.key, tab: null });
  }
  const names = books.map((b) => fold(b.name));
  books.forEach((b, i) => {
    if (words.every((w) => names[i]!.includes(w))) out.push({ entry: 'book:' + b.id, tab: null });
  });
  const labels = new Map<string, string>();
  books.forEach((b, i) => {
    for (const tab of b.tabs) {
      let label = labels.get(tab);
      if (label === undefined) labels.set(tab, (label = fold(tabLabel(tab))));
      if (words.some((w) => label.includes(w)) && words.every((w) => label.includes(w) || names[i]!.includes(w))) out.push({ entry: 'book:' + b.id, tab });
    }
  });
  return out;
}
