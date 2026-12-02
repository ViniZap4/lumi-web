// Live Reading view (lead decision 2026-12-02, live-sync investigation):
// the reader renders from the note's Y.Text, per keystroke like the Mac,
// instead of waiting for the REST body to be refetched.
//
//  - A pane already holds a live session for the note (editor, split,
//    board): share it (a pool reference, released on dispose).
//  - Otherwise join a private READ-mode session (ticket mode "read"):
//    it never sends, needs only note.read and is never handed to an
//    editor (the pool holds edit sessions only).
//
// `text` stays null until the first SyncStep2 (join empty, never seed:
// CRDT protocol §2) and while a doc that was empty at sync stays empty
// (a legacy note whose CRDT was never initialised: the REST body is the
// truth). A note emptied live renders empty. The
// consumer renders `live.text ?? restBody`. Updates are debounced like
// the split preview (PREVIEW_DEBOUNCE_MS).

import type * as Y from 'yjs';
import { PREVIEW_DEBOUNCE_MS } from './scroll-sync.ts';

/** What the reader needs from a session (EditorSession satisfies it). */
export interface ReaderSession {
  readonly ytext: Y.Text;
  readonly synced: boolean;
  whenSynced(): Promise<void>;
  destroy(): void;
}

export interface ReaderLiveDeps<S extends ReaderSession> {
  /** The pooled live session of the note, with a reference taken, or null. */
  borrow(vaultID: string, noteID: string): S | null;
  /** Give a borrowed session back. */
  giveBack(s: S): void;
  /** A private read-only session, or null when impossible (no account, offline…). */
  openRead(vaultID: string, noteID: string): Promise<S | null>;
  debounceMs?: number;
}

export class ReaderLive<S extends ReaderSession = ReaderSession> {
  /** The live body, or null (render the REST body). */
  text = $state<string | null>(null);
  private session: S | null = null;
  private borrowed = false;
  /** The doc was empty at sync: a legacy note, keep the REST body until it fills. */
  private legacyEmpty = false;
  private disposed = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    readonly vaultID: string,
    readonly noteID: string,
    private readonly deps: ReaderLiveDeps<S>,
  ) {
    void this.start();
  }

  private async start(): Promise<void> {
    let s = this.deps.borrow(this.vaultID, this.noteID);
    if (s) this.borrowed = true;
    else s = await this.deps.openRead(this.vaultID, this.noteID).catch(() => null);
    if (!s) return;
    if (this.disposed) {
      this.release(s);
      return;
    }
    this.session = s;
    s.ytext.observe(this.onChange);
    await s.whenSynced();
    if (this.disposed || this.session !== s) return;
    this.legacyEmpty = s.ytext.length === 0;
    this.flush();
  }

  private readonly onChange = (): void => {
    if (!this.session?.synced) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, this.deps.debounceMs ?? PREVIEW_DEBOUNCE_MS);
  };

  private flush(): void {
    const s = this.session;
    if (!s || this.disposed) return;
    const t = s.ytext.toString();
    if (t !== '') this.legacyEmpty = false;
    this.text = t === '' && this.legacyEmpty ? null : t;
  }

  private release(s: S): void {
    if (this.borrowed) this.deps.giveBack(s);
    else s.destroy();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    const s = this.session;
    this.session = null;
    if (s) {
      s.ytext.unobserve(this.onChange);
      this.release(s);
    }
  }
}
