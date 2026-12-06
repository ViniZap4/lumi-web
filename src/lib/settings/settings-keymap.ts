// Keys of the settings screen (SPEC-KEYMAP §4.7, context `settings`): pure
// state machine, no DOM. The screen feeds it every keydown that is not in a
// text field and acts on the returned action; held to
// spec/vectors/keymap `settings` cases (settings-keymap.vectors.test.ts).

import type { KeyLike } from '../shell-keymap.ts';

export type SettingsAction =
  | { kind: 'pending' }
  | { kind: 'move'; n: number }
  | { kind: 'top' }
  | { kind: 'bottom' }
  | { kind: 'half'; dir: 1 | -1 }
  | { kind: 'sections' }
  | { kind: 'change' }
  | { kind: 'step'; n: number }
  | { kind: 'filter' }
  | { kind: 'next' }
  | { kind: 'prev' }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'reset' }
  | { kind: 'scope'; n: 1 | -1 }
  | { kind: 'back' }
  | { kind: 'palette' }
  | { kind: 'cmdline' }
  | { kind: 'help' };

export interface SettingsKeyState {
  /** The inline number stepper is open. */
  stepper: boolean;
}

export class SettingsKeymap {
  private count = '';
  private prefix: 'g' | 'space' | null = null;

  /** The unfinished prefix (count digits, `g`, `Space`) or null. */
  get pending(): string | null {
    if (this.prefix === 'g') return this.count + 'g';
    if (this.prefix === 'space') return 'Space';
    return this.count || null;
  }

  clear(): void {
    this.count = '';
    this.prefix = null;
  }

  feed(e: KeyLike, st: SettingsKeyState): SettingsAction | null {
    const k = e.key;
    if (k === 'Shift' || k === 'Control' || k === 'Alt' || k === 'Meta') return null;
    if (e.metaKey || e.altKey) {
      this.clear();
      return null;
    }
    const prefix = this.prefix;
    const n = this.count ? Math.max(1, Math.min(Number(this.count), 999)) : 1;
    if (prefix === 'space') {
      this.clear();
      if (k === ' ') return { kind: 'palette' };
      if (k === ';') return { kind: 'cmdline' };
      return null;
    }
    if (prefix === 'g') {
      this.clear();
      return k === 'g' && !e.ctrlKey ? { kind: 'top' } : null;
    }
    if (e.ctrlKey) {
      this.clear();
      if (k === 'd') return { kind: 'half', dir: 1 };
      if (k === 'u') return { kind: 'half', dir: -1 };
      if (k === 'r') return { kind: 'redo' };
      return null;
    }
    if (/^[1-9]$/.test(k) || (k === '0' && this.count)) {
      this.count += k;
      return { kind: 'pending' };
    }
    this.count = '';
    const step = st.stepper;
    switch (k) {
      case 'j':
      case 'ArrowDown': return { kind: 'move', n };
      case 'k':
      case 'ArrowUp': return { kind: 'move', n: -n };
      case 'g': this.prefix = 'g'; return { kind: 'pending' };
      case 'G': return { kind: 'bottom' };
      case 'h':
      case 'ArrowLeft': return step ? { kind: 'step', n: -1 } : { kind: 'sections' };
      case 'l':
      case 'ArrowRight': return step ? { kind: 'step', n: 1 } : { kind: 'change' };
      case 'Enter': return { kind: 'change' };
      case '-': return step ? { kind: 'step', n: -1 } : null;
      case '+': return step ? { kind: 'step', n: 1 } : null;
      case 'H': return step ? { kind: 'step', n: -10 } : null;
      case 'L': return step ? { kind: 'step', n: 10 } : null;
      case '/': return { kind: 'filter' };
      case 'n': return { kind: 'next' };
      case 'N': return { kind: 'prev' };
      case 'u': return { kind: 'undo' };
      case 'R': return { kind: 'reset' };
      case 'Tab': return { kind: 'scope', n: e.shiftKey ? -1 : 1 };
      case 'Escape': return { kind: 'back' };
      case '?': return { kind: 'help' };
      case ' ': this.prefix = 'space'; return { kind: 'pending' };
      default: return null;
    }
  }
}
