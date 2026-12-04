// Início's keys (SPEC-KEYMAP context `home`, HOME2 2026-12-03): the
// explorer's motions through lib/shell-keymap's 'list' context (counts,
// gg/G, ⌃d/⌃u, / n N, h/l, Esc, gb, g1–g9, Space, `,`, `?`) plus the
// keys only Início has. Pure; HomeView runs the actions.
//
// Keyboard pass (owner 2026-12-03, "ainda não está muito bom com vim
// motion e controle só com o keyboard"): `f`/`F` hint mode, `m` (and the
// menu key, ⇧F10) the item menu of the cursor row, `gS` the status
// picker of a Hoje task, `e`/`i` open like ⏎ (the explorer's edit key).
// `u` undoes Início's last write and `.` repeats it on the cursor's Hoje
// item (x, status, reagendar; SPEC-KEYMAP history.undo / history.repeat).

import { ShellKeymap, type KeyLike, type ShellAction } from '../shell-keymap.ts';

export type HomeAction =
  | ShellAction
  /** Tab / Shift-Tab. */
  | { kind: 'section'; dir: 1 | -1 }
  /** `x`: conclude the Hoje item. */
  | { kind: 'toggle' }
  /** `o`: open the note in a split. */
  | { kind: 'split' }
  /** `b`: Recentes → the next book (or all). */
  | { kind: 'recentsBook' }
  /** `gS`: the status picker of the Hoje task / card. */
  | { kind: 'statusPick' }
  /** `u`: undo Início's last write (x, status, reagendar). */
  | { kind: 'undo' }
  /** `.`: repeat the last write on the cursor's Hoje item. */
  | { kind: 'repeat' };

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
    if (e.key === 'Tab' && plain) {
      this.km.reset();
      return { kind: 'section', dir: e.shiftKey ? -1 : 1 };
    }
    // `gS` (SPEC-KEYMAP task.status.pick): the shell keymap has no `g S`,
    // so it is read here before the `g` prefix is dropped.
    if (e.key === 'S' && plain && this.km.chord === 'g') {
      this.km.reset();
      return { kind: 'statusPick' };
    }
    const a = this.km.feed(e, 'list', mac);
    if (a) return a.kind === 'edit' ? { kind: 'open' } : a;
    if (!plain) return null;
    switch (e.key) {
      case 'x': return { kind: 'toggle' };
      case 'o': return { kind: 'split' };
      case 'b': return { kind: 'recentsBook' };
      case 'r': return { kind: 'refresh' };
      case 'f': return { kind: 'hints' };
      case 'm': return { kind: 'menu' };
      case 'u': return { kind: 'undo' };
      case '.': return { kind: 'repeat' };
      default: return null;
    }
  }
}
