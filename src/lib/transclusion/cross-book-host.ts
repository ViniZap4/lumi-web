// The transclusion host of a book that is not the open one (SPEC-PARTE2
// §3.1): a cross-book pane, or the hover card of a link inside one.
// Targets resolve against that book's list (foreign-notes), bodies come
// from its open live session or the note-content cache of that book.

import { BookTranscludeHost } from './host.svelte.ts';
import { foreignNotes } from '../foreign-notes.svelte.ts';
import { findNoteByWiki, wikiDetail } from '../link-open.ts';
import { editorPool } from '../editor-boot.ts';
import { loadNote } from '../note-content.ts';

export function crossBookTranscludeHost(vaultID: string): BookTranscludeHost {
  return new BookTranscludeHost({
    notes: () => foreignNotes.list(vaultID),
    vault: () => vaultID,
    find: (target, fromPath) => findNoteByWiki(foreignNotes.list(vaultID), target, fromPath ?? ''),
    candidates: (target, fromPath) => wikiDetail(foreignNotes.list(vaultID), target, fromPath).ambiguous?.length ?? 1,
    live: (id) => {
      const s = editorPool.peek(vaultID, id);
      return s && s.synced && s.protocolState !== 'closed' ? s.ytext : null;
    },
    fetch: async (id) => (await loadNote(vaultID, id)).content.body ?? '',
  });
}
