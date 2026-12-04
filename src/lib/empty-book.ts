// "No dead ends" (SPEC-PARTE2 §2, HOME2): a book with no note in view is
// never blank. Whenever the shell *arrives* at an open book with nothing
// in its primary pane — the book opened on nothing, the last note or pane
// closed (`q`, `Ctrl-w q`, `:q`), a note deleted elsewhere, a deep link or
// Início item whose note is gone, a cross-book hand-off that closed the
// primary, the agenda / calendar closed, a server book whose list finished
// loading — the floating explorer comes up at the right folder. Closing
// the explorer on purpose (Esc) leaves the quiet backdrop, which is not a
// new arrival, so it never bounces back open.
//
// One guard fed by a snapshot of the shell (port of the Mac's LumiKit
// EmptyBookGuard), instead of each path remembering to open the explorer.

/** What the shell shows of the open book, as the guard needs it. */
export interface EmptyBookSnapshot {
  /** The open book (null: none). */
  bookID: string | null;
  /** Início covers the book. */
  inicio?: boolean;
  /** A note or a surface (agenda / calendar) fills the primary pane, or
   *  is on its way there (a transition in flight). */
  noteOpen?: boolean;
  /** The book can show anything; false shows a placeholder (revoked,
   *  needs sign-in, the list failed), which is not blank. */
  available?: boolean;
  /** The book's opening is still being decided (its list loading, a deep
   *  link or an Início request pending): wait for it. */
  loading?: boolean;
  /** The floating explorer is up. */
  explorerShown?: boolean;
  /** Something modal has the keyboard (palette, help, a dialog). */
  modal?: boolean;
}

/** Why the book came to show nothing (where the explorer opens). */
export type EmptyBookReason =
  /** The book was entered (opened, became reachable): "Ao abrir um
   *  livro" decides the folder (root / last folder). */
  | 'entered'
  /** A note, pane or surface closed in the same book: the explorer opens
   *  on the closed note's row (its folder when the note is gone). */
  | 'closed';

export type EmptyBookAction = { kind: 'none' } | { kind: 'explore'; reason: EmptyBookReason };

/** An open, reachable book with nothing in view. */
export function isEmptyBook(s: EmptyBookSnapshot): boolean {
  return s.bookID != null && !s.inicio && !s.noteOpen && s.available !== false;
}

const NONE: EmptyBookAction = { kind: 'none' };

/** Watches the shell's snapshots and says when to bring the explorer up. */
export class EmptyBookGuard {
  private last: EmptyBookSnapshot | null = null;
  private pending: EmptyBookReason | null = null;

  /** An arrival is waiting (loading, a modal up). */
  get isPending(): boolean {
    return this.pending != null;
  }

  /** Feed every change of the snapshot; `explore` = open the explorer now. */
  step(s: EmptyBookSnapshot): EmptyBookAction {
    const prev = this.last;
    this.last = { ...s };
    if (!isEmptyBook(s)) {
      this.pending = null;
      return NONE;
    }
    if (!(prev && isEmptyBook(prev) && prev.bookID === s.bookID)) {
      // A new arrival at an empty book (still the same empty book: only
      // a waiting arrival matters, so Esc on the explorer stays put).
      const entered = !prev || prev.bookID !== s.bookID || !!prev.inicio || prev.available === false;
      this.pending = entered ? 'entered' : 'closed';
    }
    const reason = this.pending;
    if (!reason) return NONE;
    if (s.explorerShown) {
      // Something already brought it up (the book's own opening).
      this.pending = null;
      return NONE;
    }
    if (s.loading || s.modal) return NONE;
    this.pending = null;
    return { kind: 'explore', reason };
  }

  reset(): void {
    this.last = null;
    this.pending = null;
  }
}
