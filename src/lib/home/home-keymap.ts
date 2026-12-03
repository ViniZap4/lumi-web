// Início's keys (SPEC-KEYMAP context `home`, HOME2 2026-12-03): the
// explorer's motions through lib/shell-keymap's 'list' context (counts,
// gg/G, ⌃d/⌃u, / n N, h/l, Esc, gb, g1–g9, Space, `,`, `?`) plus the
// keys only Início has. Pure; HomeView runs the actions.

import { ShellKeymap, type KeyLike, type ShellAction } from '../shell-keymap.ts';

export type HomeAction =
  | ShellAction
  /** Tab / Shift-Tab. */
  | { kind: 'section'; dir: 1 | -1 }
  /** `x`: conclude the Hoje item. */
  | { kind: 'toggle' }
  /** `o`: open the note in a split. */
  | { kind: 'split' }
  /** `f`: Recentes → the next book (or all). */
  | { kind: 'recentsBook' };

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
    if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      this.km.reset();
      return { kind: 'section', dir: e.shiftKey ? -1 : 1 };
    }
    const a = this.km.feed(e, 'list', mac);
    if (a) return a;
    if (e.ctrlKey || e.metaKey || e.altKey) return null;
    switch (e.key) {
      case 'x': return { kind: 'toggle' };
      case 'o': return { kind: 'split' };
      case 'f': return { kind: 'recentsBook' };
      case 'r': return { kind: 'refresh' };
      default: return null;
    }
  }
}
