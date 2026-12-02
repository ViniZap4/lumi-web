// The book's wiring for the live Reading view (lib/reader-live.svelte.ts):
// share a pane's pooled session, else join a private read-mode session.
import { editorPool, loadEditorSession, planSession, startSession } from './editor-boot.ts';
import { createNoteWsTicket } from './api.ts';
import { ReaderLive } from './reader-live.svelte.ts';
import type { EditorSession } from './editor-session.svelte.ts';

export function bookReaderLive(vaultID: string, noteID: string): ReaderLive<EditorSession> {
  return new ReaderLive<EditorSession>(vaultID, noteID, {
    borrow: (v, n) => {
      const live = editorPool.peek(v, n);
      return live ? editorPool.acquire(v, n, () => live) : null;
    },
    giveBack: (s) => editorPool.release(s, { defer: true }),
    openRead: async (v, n) => {
      const [Ctor, plan] = await Promise.all([loadEditorSession(), planSession(v, n)]);
      if (typeof plan === 'string') return null;
      // Read mode: needs only note.read, never sends, no offline replica.
      return startSession(Ctor, {
        ...plan,
        options: { ...plan.options, readOnly: true, offline: undefined, fetchTicket: () => createNoteWsTicket(v, n, 'read') },
      });
    },
  });
}
