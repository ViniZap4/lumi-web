// The book switcher (SPEC-PARTE2 §2, owner 2026-12-04): a dropdown
// anchored under the book chip at the top of the shell (a top sheet on
// narrow screens). It replaced the floating explorer's books level.
//
// - A filter input on top, focused and empty; typing filters by book
//   or account name (case- and accent-insensitive).
// - Books grouped under account headers (`user@server`, "Este
//   aparelho" for local books); headers are not rows.
// - Three action rows after the books: "Novo livro", "Ligar livro de
//   um servidor", "Contas e servidores".
//
// Pure: the model and the key grammar. BookSwitcher.svelte renders it.

import { accountGroups, type AccountGroup } from './books-nav.ts';
import { selectorOrder, type Book } from './books-model.ts';
import { matches } from './list-motion.ts';
import { serverLabel } from './serverurl.ts';
import { ShellKeymap, CHORD_TIMEOUT_MS, type KeyLike, type ShellAction } from './shell-keymap.ts';
import t from './i18n/catalog/books.ts';

export type SwitcherActionId = 'new' | 'link' | 'accounts';

export const SWITCHER_ACTIONS: readonly SwitcherActionId[] = ['new', 'link', 'accounts'];

/** The action row's label in the active language. */
export function switcherActionLabel(id: SwitcherActionId): string {
  const s = t.switcher;
  return id === 'new' ? s.newBook : id === 'link' ? s.link : s.accounts;
}

export type SwitcherRow =
  | { kind: 'book'; book: Book; group: number; /** g1–g9 (selector order), else null. */ n: number | null }
  | { kind: 'action'; id: SwitcherActionId; label: string };

export interface SwitcherModel {
  groups: AccountGroup[];
  /** Every cursor row in order: the books, then the action rows. */
  rows: SwitcherRow[];
  /** Books shown (after the filter). */
  bookCount: number;
}

/** Account header text: `user@server`, "Este aparelho" for local books. */
export function groupLabel(g: Pick<AccountGroup, 'server_url' | 'account'>): string {
  return g.server_url ? `${g.account}@${serverLabel(g.server_url)}` : t.thisDevice;
}

/** The switcher's groups and rows for `query`. */
export function switcherModel(list: readonly Book[], query: string): SwitcherModel {
  const order = selectorOrder(list);
  const q = query.trim();
  const groups = accountGroups(list)
    .map((g) => (q ? { ...g, books: g.books.filter((b) => matches(`${b.name} ${g.account}`, q)) } : g))
    .filter((g) => g.books.length > 0);
  const rows: SwitcherRow[] = [];
  groups.forEach((g, gi) => {
    for (const b of g.books) {
      const i = order.findIndex((x) => x.id === b.id);
      rows.push({ kind: 'book', book: b, group: gi, n: i >= 0 && i < 9 ? i + 1 : null });
    }
  });
  const bookCount = rows.length;
  for (const id of SWITCHER_ACTIONS) rows.push({ kind: 'action', id, label: switcherActionLabel(id) });
  return { groups, rows, bookCount };
}

/** Row index of `bookID` (the open book), else the first row. */
export function rowOf(m: SwitcherModel, bookID: string | null): number {
  const i = m.rows.findIndex((r) => r.kind === 'book' && r.book.id === bookID);
  return i >= 0 ? i : 0;
}

export function clampRow(i: number, len: number): number {
  return len <= 0 ? 0 : Math.max(0, Math.min(len - 1, i));
}

// ---- keys -------------------------------------------------------------------

export type SwitcherCmd =
  | { kind: 'move'; n: number }
  | { kind: 'top' }
  | { kind: 'bottom' }
  | { kind: 'open' }
  /** `o`: the book's last note in a cross-book pane. */
  | { kind: 'split' }
  | { kind: 'close' }
  /** Esc with text in the filter. */
  | { kind: 'clear' }
  /** Tab: leave the input for the list (j/k/l/q/o/f… become keys). */
  | { kind: 'leave' }
  /** `/` (or Shift-Tab) in the list: back to the input. */
  | { kind: 'focusFilter' }
  /** Text for the filter (a key typed in the list, or `g` + a letter). */
  | { kind: 'type'; text: string }
  | { kind: 'book'; n: number }
  | { kind: 'prevBook' }
  | { kind: 'nextBook' }
  | { kind: 'hints'; split?: boolean }
  | { kind: 'new' }
  /** Keys that leave the switcher for the app (palette, help, settings). */
  | { kind: 'app'; a: ShellAction }
  /** Consumed (a count, a `g` prefix, a key with nothing to do here). */
  | { kind: 'pending' }
  | { kind: 'none' };

export interface SwitcherKeyState {
  /** Focus is in the filter input. */
  inInput: boolean;
  filter: string;
}

/** Letters the list keeps as keys; any other letter goes to the filter. */
const LIST_KEYS = new Set(Array.from('jklhgGqofFa'));

/**
 * The switcher's key grammar. In the input: arrows and Ctrl-n / Ctrl-p
 * always move, Enter opens, Tab leaves for the list, Esc clears then
 * closes; while the filter is empty `j`/`k`, `g1`–`g9`, `gg` and `[`/`]`
 * are keys too (anything else types). In the list: the explorer's keymap
 * (so the SPEC-KEYMAP `books` vectors hold) plus `q` close, `o` beside,
 * `/` back to the filter; other letters type into the filter.
 *
 * Returns null for keys to leave alone (the input types them).
 */
export class SwitcherKeys {
  private readonly km: ShellKeymap;
  private gAt: number | null = null;

  constructor(private readonly now: () => number = Date.now) {
    this.km = new ShellKeymap(now);
  }

  get pending(): string | null {
    if (this.gAt != null && this.now() - this.gAt < CHORD_TIMEOUT_MS) return 'g';
    return this.km.pending;
  }

  reset(): void {
    this.gAt = null;
    this.km.reset();
  }

  feed(e: KeyLike, s: SwitcherKeyState): SwitcherCmd | null {
    if (e.metaKey || e.altKey) {
      this.reset();
      return null;
    }
    // Both modes.
    if (e.ctrlKey) {
      const k = e.key.toLowerCase();
      if (k === 'n' || k === 'p') {
        this.reset();
        return { kind: 'move', n: k === 'n' ? 1 : -1 };
      }
    }
    if (!e.ctrlKey) {
      switch (e.key) {
        case 'ArrowDown': this.reset(); return { kind: 'move', n: 1 };
        case 'ArrowUp': this.reset(); return { kind: 'move', n: -1 };
        case 'Enter': this.reset(); return { kind: 'open' };
        case 'Escape': this.reset(); return s.filter ? { kind: 'clear' } : { kind: 'close' };
        case 'Tab':
          this.reset();
          if (s.inInput) return e.shiftKey ? null : { kind: 'leave' };
          return { kind: 'focusFilter' };
      }
    }
    return s.inInput ? this.feedInput(e, s) : this.feedList(e);
  }

  private feedInput(e: KeyLike, s: SwitcherKeyState): SwitcherCmd | null {
    if (e.ctrlKey || e.key.length !== 1) return null;
    const ch = e.key;
    // A `g` waiting for its second key.
    if (this.gAt != null) {
      const armed = this.now() - this.gAt < CHORD_TIMEOUT_MS;
      this.gAt = null;
      if (armed) {
        if (/^[1-9]$/.test(ch)) return { kind: 'book', n: Number(ch) };
        if (ch === 'g') return { kind: 'top' };
        return { kind: 'type', text: 'g' + ch };
      }
    }
    if (s.filter !== '') return null;
    switch (ch) {
      case 'j': return { kind: 'move', n: 1 };
      case 'k': return { kind: 'move', n: -1 };
      case '[': return { kind: 'prevBook' };
      case ']': return { kind: 'nextBook' };
      case 'g':
        this.gAt = this.now();
        return { kind: 'pending' };
    }
    return null;
  }

  private feedList(e: KeyLike): SwitcherCmd {
    const ch = e.key;
    const plain = !e.ctrlKey && ch.length === 1;
    if (plain && !this.km.pending) {
      if (ch === 'q') return { kind: 'close' };
      if (ch === 'o') return { kind: 'split' };
      if (ch === '/') return { kind: 'focusFilter' };
      if (/^\p{L}$/u.test(ch) && !LIST_KEYS.has(ch)) return { kind: 'type', text: ch };
    }
    const a = this.km.feed(e, 'explorer');
    if (!a) return { kind: 'none' };
    switch (a.kind) {
      case 'pending': return { kind: 'pending' };
      case 'move': return { kind: 'move', n: a.n };
      case 'halfPage': return { kind: 'move', n: a.dir * 4 };
      case 'page': return { kind: 'move', n: a.dir * 8 };
      case 'top': return { kind: 'top' };
      case 'bottom': return { kind: 'bottom' };
      case 'open': return { kind: 'open' };
      // `h`: there is no level above the switcher (the accounts are its
      // group headers).
      case 'parent': return { kind: 'none' };
      case 'clearOrBack': return { kind: 'close' };
      case 'close': return { kind: 'close' };
      case 'book': return { kind: 'book', n: a.n };
      case 'prevBook': return { kind: 'prevBook' };
      case 'nextBook': return { kind: 'nextBook' };
      case 'hints': return a.split ? { kind: 'hints', split: true } : { kind: 'hints' };
      case 'create': return { kind: 'new' };
      case 'filter': return { kind: 'focusFilter' };
      case 'palette':
      case 'command':
      case 'help':
      case 'settings':
        return { kind: 'app', a };
      default: return { kind: 'none' };
    }
  }
}
