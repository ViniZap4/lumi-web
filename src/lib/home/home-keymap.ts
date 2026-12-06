// Início's keys (SPEC-KEYMAP context `home`, HOME3 2026-12-06): the
// explorer's motions through lib/shell-keymap's 'list' context (counts,
// gg/G, ⌃d/⌃u, / n N, h/l, Esc, gb, g1–g9, Space, `,`, `?`) over the one
// list of books, plus `o` (split), `t` (agenda), `a` (new book), `m`
// (menu), `f`/`F` hints, `r` refresh, `e`/`i` open like ⏎. HOME3 dropped
// Tab/S-Tab, b, x, gS, u and `.`. Pure; HomeView runs the actions.

import { ShellKeymap, type KeyLike, type ShellAction } from '../shell-keymap.ts';

export type HomeAction =
  | ShellAction
  /** `o`: open the note in a split. */
  | { kind: 'split' }
  /** `t`: the agenda (agenda.open). */
  | { kind: 'agenda' }
  /** `a`: create a book (books.create). */
  | { kind: 'newBook' };

export class HomeKeymap {
  private readonly km: ShellKeymap;

  constructor(now: () => number = Date.now) {
    this.km = new ShellKeymap(now);
  }

  get pending(): string | null {
    return this.km.pending;
  }

  reset(): void {
    this.km.reset();
  }

  feed(e: KeyLike, mac?: boolean): HomeAction | null {
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    const a = this.km.feed(e, 'list', mac);
    if (a) return a.kind === 'edit' ? { kind: 'open' } : a.kind === 'create' ? { kind: 'newBook' } : a;
    if (!plain) return null;
    switch (e.key) {
      case 'o': return { kind: 'split' };
      case 'r': return { kind: 'refresh' };
      case 'f': return { kind: 'hints' };
      case 'm': return { kind: 'menu' };
      case 't': return { kind: 'agenda' };
      case 'a': return { kind: 'newBook' };
      default: return null;
    }
  }
}
