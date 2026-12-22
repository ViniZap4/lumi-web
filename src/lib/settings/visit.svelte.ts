// Another book's settings (LUMI-362, SPEC-SETTINGS §2.1). The stores behind
// a book's tabs hold one book, the active one, so choosing another book in
// the settings list opens it the way any book opens (`books.setActive`: the
// pane releases its session, the pool keeps what was not sent). This holds
// the way back: Esc returns to the book, note, scroll and mode one came from.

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
    books.setActive(id);
  }

  /** Return to where the settings opened. */
  back(): void {
    const o = this.origin;
    if (!o) return;
    this.origin = null;
    bookShell.away = false;
    // The book may have left the list meanwhile (removed, account gone).
    if (o.bookID && books.list.some((b) => b.id === o.bookID)) books.setActive(o.bookID);
    else bookShell.kept = null;
    if (o.home) books.openHome();
    else if (o.picker) books.openPicker();
    books.bookless = o.bookless;
    // Looking at settings is not an account switch (`Space u Enter`).
    books.previousAccount = o.previousAccount;
  }

  /** Stay in the book on screen: the way back is forgotten. */
  stay(): void {
    if (!bookShell.away) return;
    bookShell.away = false;
    this.origin = null;
    bookShell.kept = null;
  }
}

export const bookVisit = new BookVisit();
