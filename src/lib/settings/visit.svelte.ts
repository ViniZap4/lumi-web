// Another book's settings (LUMI-362, SPEC-SETTINGS §2.1). The stores behind
// a book's tabs hold one book, the active one, so choosing another book in
// the settings list opens it the way any book opens (`books.setActive`: the
// pane releases its session, the pool keeps what was not sent). This holds
// the way back: Esc returns to the book, note, scroll and mode one came from.

import { accounts } from '../accounts.svelte.ts';
import { books } from '../books.svelte.ts';
import { keepBook } from './keep.svelte.ts';
import { bookShell } from './shell.ts';

interface Origin {
  /** The book one came from; null on Início or in the overview with none. */
  bookID: string | null;
  home: boolean;
  picker: boolean;
  /** What "Voltar para …" names. */
  title: string;
  bookless: string | null;
  previousAccount: string | null;
}

class BookVisit {
  /** Set while the active book is not the one the settings opened over. */
  origin = $state.raw<Origin | null>(null);
  /** The book visited. */
  private at = '';

  /** Open book `id` for its settings. The first visit keeps the way back;
   *  choosing the book one came from is going back. */
  go(id: string, title: string): void {
    const o = this.origin;
    if (o && !o.home && !o.picker && o.bookID === id) return this.back();
    if (!o) {
      const home = books.homeOpen;
      const picker = books.pickerOpen;
      if (!home && !picker && books.activeID === id) return;
      bookShell.kept = !home && !picker && bookShell.ws ? keepBook(bookShell.ws) : null;
      this.origin = { bookID: books.activeID, home, picker, title, bookless: books.bookless, previousAccount: books.previousAccount };
      bookShell.away = true;
    }
    // Looking is not opening: the book one came from stays the last one.
    this.at = id;
    books.setActive(id, true);
  }

  /** Return to where the settings opened. */
  back(): void {
    const o = this.origin;
    if (!o) return;
    this.origin = null;
    bookShell.away = false;
    // The book may have left the list meanwhile (removed, its account
    // signed out): then Início, never the book of someone else.
    const b = books.list.find((x) => x.id === o.bookID);
    const there = !!b && !!accounts.get(books.accountKeyOf(b));
    if (there) books.setActive(b.id, true);
    else bookShell.kept = null;
    if (o.picker) books.openPicker();
    else if (o.home || !there) books.openHome();
    const known = (key: string | null) => (key && accounts.get(key) ? key : null);
    books.bookless = known(o.bookless);
    // Looking at settings is not an account switch (`Space u Enter`).
    books.previousAccount = known(o.previousAccount);
  }

  /** Stay in the book on screen: the way back is forgotten. */
  stay(): void {
    if (!bookShell.away) return;
    bookShell.away = false;
    this.origin = null;
    bookShell.kept = null;
    // Now it is open, as any other: the last book, and the one a reload
    // opens. Later, because a teardown reads the active book as it was.
    const at = this.at;
    queueMicrotask(() => {
      if (books.activeID === at && !books.homeOpen && !books.pickerOpen && !bookShell.away) books.setActive(at);
    });
  }
}

export const bookVisit = new BookVisit();
