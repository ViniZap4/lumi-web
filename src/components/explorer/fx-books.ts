// Helpers for book rows (the book switcher, Início → Livros).

import { notes } from '../../lib/notes.svelte.ts';
import { books } from '../../lib/books.svelte.ts';
import { sync } from '../../lib/sync.svelte.ts';
import { noteCountOf } from '../../lib/book-counts.ts';

/** Notes in a book: live for the open one, last known for the rest. */
export function noteCount(b: { id: string; vault_id: string }): number | null {
  return b.id === books.activeID && notes.list.length ? notes.list.length : noteCountOf(b.vault_id);
}

export const statusOf = (b: (typeof books.list)[number]) => sync.statusOf(b);
