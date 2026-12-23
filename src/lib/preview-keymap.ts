// The split preview's keys (see preview-keys.ts). Pure and DOM-free. The
// editor component carries it: the preview only exists beside the editor, so
// the shell doesn't need it before.

import type { KeyLike } from './pane-nav.ts';
import type { PreviewAction } from './preview-keys.ts';

export const PREVIEW_CHORD_MS = 800;
const MAX_COUNT = 9999;

export class PreviewKeymap {
  private prefix: 'g' | '[' | ']' | null = null;
  private prefixAt = 0;
  private spaceAt = -Infinity;
  private count: number | null = null;

  constructor(private now: () => number = Date.now) {}

  get pending(): string | null {
    if (this.prefix && this.now() - this.prefixAt >= PREVIEW_CHORD_MS) this.prefix = null;
    const c = this.count != null ? String(this.count) : '';
    const p = this.prefix ?? '';
    return c || p ? c + p : null;
  }

  reset(): void {
    this.prefix = null;
    this.count = null;
  }

  /** null = not bound (the browser keeps it: Tab, Cmd-c, …). */
  feed(e: KeyLike): PreviewAction | null {
    if (e.metaKey || e.altKey) {
      this.reset();
      return null;
    }
    if (e.ctrlKey) {
      this.reset();
      switch (e.key.toLowerCase()) {
        case 'd': return { kind: 'scroll', unit: 'half', n: 1 };
        case 'u': return { kind: 'scroll', unit: 'half', n: -1 };
        default: return null;
      }
    }
    switch (e.key) {
      case 'ArrowDown': return { kind: 'scroll', unit: 'line', n: this.takeCount() };
      case 'ArrowUp': return { kind: 'scroll', unit: 'line', n: -this.takeCount() };
      case 'PageDown': this.reset(); return { kind: 'scroll', unit: 'page', n: 1 };
      case 'PageUp': this.reset(); return { kind: 'scroll', unit: 'page', n: -1 };
      case 'Home': this.reset(); return { kind: 'top' };
      case 'End': this.reset(); return { kind: 'bottom' };
      case 'Enter': this.reset(); return { kind: 'open' };
      case 'Escape': this.reset(); return { kind: 'back' };
    }
    const ch = e.key;
    if (ch.length !== 1) return null;

    if (this.prefix) {
      const p = this.prefix;
      const armed = this.now() - this.prefixAt < PREVIEW_CHORD_MS;
      this.prefix = null;
      if (armed) {
        if (p === 'g' && ch === 'g') { this.count = null; return { kind: 'top' }; }
        if (p === 'g' && ch === 'f') { this.count = null; return { kind: 'follow' }; }
        if (p === '[' && ch === '[') return { kind: 'heading', dir: -1, n: this.takeCount() };
        if (p === ']' && ch === ']') return { kind: 'heading', dir: 1, n: this.takeCount() };
      }
      // Unknown second key: treat it on its own.
    }

    if (/^[0-9]$/.test(ch) && (ch !== '0' || this.count != null)) {
      this.count = Math.min(MAX_COUNT, (this.count ?? 0) * 10 + Number(ch));
      return { kind: 'pending' };
    }

    switch (ch) {
      case 'g':
      case '[':
      case ']':
        this.prefix = ch;
        this.prefixAt = this.now();
        return { kind: 'pending' };
      case 'j': return { kind: 'scroll', unit: 'line', n: this.takeCount() };
      case 'k': return { kind: 'scroll', unit: 'line', n: -this.takeCount() };
      case 'd': return { kind: 'scroll', unit: 'half', n: this.takeCount() };
      case 'u': return { kind: 'scroll', unit: 'half', n: -this.takeCount() };
      case ' ':
        // Space still pages here; a `;` right after it is `Space ;`,
        // lumi's command line (`:` is vim only, owner 2026-12-01).
        this.spaceAt = this.now();
        return { kind: 'scroll', unit: 'page', n: e.shiftKey ? -1 : 1 };
      case ';':
        if (this.now() - this.spaceAt < PREVIEW_CHORD_MS) { this.count = null; this.spaceAt = -Infinity; return { kind: 'command' }; }
        break;
      case 'b': this.count = null; return { kind: 'scroll', unit: 'page', n: -1 };
      case 'G': this.count = null; return { kind: 'bottom' };
      case '}': return { kind: 'heading', dir: 1, n: this.takeCount() };
      case '{': return { kind: 'heading', dir: -1, n: this.takeCount() };
      case '/': this.count = null; return { kind: 'find' };
      case 'n': this.count = null; return { kind: 'findNext', dir: 1 };
      case 'N': this.count = null; return { kind: 'findNext', dir: -1 };
      case 'f':
      case 'F': this.count = null; return { kind: 'hints' };
      case 'y': this.count = null; return { kind: 'yank' };
      case 'q':
      case 'e':
      case 'i': this.count = null; return { kind: 'back' };
      case '?': this.count = null; return { kind: 'help' };
      case 'K': this.count = null; return { kind: 'hover' };
      case '-': this.count = null; return { kind: 'floatExplorer' };
    }
    this.count = null;
    return null;
  }

  private takeCount(): number {
    const n = Math.max(1, this.count ?? 1);
    this.count = null;
    return n;
  }
}
