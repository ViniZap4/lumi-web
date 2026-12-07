// SPEC-KEYMAP §4.10 / SPEC-NAVEGACAO: the keys that navigate history,
// start hint mode, drive the side panel and open windows, as one pure
// resolver. The shell, the editor and the project view feed their
// keydowns here; the vector test (nav-keys.vectors.test.ts) holds it to
// spec/vectors/keymap. DOM-free.

export type NavContext =
  | 'reader' | 'preview' | 'explorer' | 'board.read' | 'board.edit' | 'canvas.read' | 'canvas.edit' | 'home'
  | 'projects2' | 'project' | 'calendar' | 'settings' | 'books' | 'books.overview' | 'panel' | 'editor.normal' | 'editor.visual';

export type NavCommandId =
  | 'nav.back' | 'nav.forward' | 'hints.start' | 'window.new' | 'window.open.note'
  | 'panel.toggle' | 'panel.focus' | 'panel.close' | 'panel.dock' | 'project.display'
  | 'cursor.down' | 'cursor.up' | 'project.item.open' | 'project.item.edit';

export interface NavResult {
  command: NavCommandId | 'pending';
  args?: Record<string, unknown>;
  /** Reader-ish `f` explains the change once ("f agora é dicas"). */
  notice?: boolean;
}

export interface NavState {
  /** The vim jumplist has an older / newer position (editor only). */
  jumps?: boolean;
  /** A panel is open. */
  panel?: boolean;
}

export type KeyLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'> & { shiftKey?: boolean };

const EDITOR: readonly NavContext[] = ['editor.normal', 'editor.visual'];
const isEditor = (c: NavContext) => EDITOR.includes(c);
const WIN_N: readonly NavContext[] = ['reader', 'preview', 'editor.normal', 'board.read', 'board.edit', 'canvas.read', 'canvas.edit', 'home', 'projects2'];
const WIN_T: readonly NavContext[] = ['reader', 'preview', 'editor.normal', 'board.read', 'board.edit', 'canvas.read', 'canvas.edit'];
const PANEL_TOGGLE: readonly NavContext[] = ['projects2', 'project', 'board.read', 'board.edit', 'panel'];
const PANEL_DOCK: readonly NavContext[] = ['projects2', 'board.read', 'board.edit', 'panel'];
const HINTS_F: readonly NavContext[] = ['reader', 'preview', 'explorer', 'board.read', 'canvas.read', 'home', 'books', 'books.overview', 'settings', 'panel', 'project', 'projects2', 'calendar'];
/** `f` is page-down-free hints here but the old key is worth a hint. */
const F_NOTICE: readonly NavContext[] = ['reader', 'board.read', 'canvas.read'];

export const NAV_CHORD_MS = 800;

export class NavKeymap {
  private prefix: 'space' | 'space.w' | 'ctrl-w' | null = null;
  private at = 0;
  constructor(private now: () => number = Date.now) {}

  get pending(): string | null {
    this.expire();
    return this.prefix === 'space' ? 'Space' : this.prefix === 'space.w' ? 'Space w' : this.prefix === 'ctrl-w' ? '⌃w' : null;
  }
  reset(): void {
    this.prefix = null;
  }
  private expire(): void {
    if (this.prefix && this.now() - this.at >= NAV_CHORD_MS * (this.prefix === 'ctrl-w' ? 2 : 1)) this.prefix = null;
  }
  private arm(p: 'space' | 'space.w' | 'ctrl-w'): NavResult {
    this.prefix = p;
    this.at = this.now();
    return { command: 'pending' };
  }

  /** null = not one of these keys (the caller goes on). */
  feed(e: KeyLike, context: NavContext, state: NavState = {}): NavResult | null {
    this.expire();
    const p = this.prefix;
    this.prefix = null;
    const k = e.key;
    const ctrl = e.ctrlKey && !e.metaKey && !e.altKey;

    if (p === 'ctrl-w') return this.afterCtrlW(k, context, state);
    if (p === 'space') {
      if (k === '[') return { command: 'nav.back' };
      if (k === ']') return { command: 'nav.forward' };
      if (k === 'w') return this.arm('space.w');
      if (isEditor(context) && k === 'h') return { command: 'hints.start' };
      if (isEditor(context) && k === 'H') return { command: 'hints.start', args: { split: true } };
      return null;
    }
    if (p === 'space.w') {
      if (k === 'N' && WIN_N.includes(context)) return { command: 'window.new' };
      if (k === 'T' && WIN_T.includes(context)) return { command: 'window.open.note' };
      return null;
    }

    // History: one key set everywhere (the editor keeps vim's jumplist first).
    if (ctrl && !e.shiftKey && (k === 'o' || k === 'i')) {
      if (isEditor(context) && state.jumps !== false) return null;
      return { command: k === 'o' ? 'nav.back' : 'nav.forward' };
    }
    if (e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && (k === '[' || k === ']')) return { command: k === '[' ? 'nav.back' : 'nav.forward' };
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (k === 'ArrowLeft' || k === 'ArrowRight')) return { command: k === 'ArrowLeft' ? 'nav.back' : 'nav.forward' };
    // Hint mode from anywhere, typing included.
    if (ctrl && e.shiftKey && (k === 'h' || k === 'H')) return { command: 'hints.start' };
    if (e.ctrlKey || e.metaKey || e.altKey) {
      if (ctrl && !e.shiftKey && k === 'w') return this.arm('ctrl-w');
      return null;
    }

    // Plain keys.
    if (k === ' ' && !e.shiftKey && (isEditor(context) || context !== 'explorer')) return this.arm('space');
    if (context === 'panel') {
      switch (k) {
        case 'Tab': return { command: 'panel.focus' };
        case 'Escape':
        case 'q': return { command: 'panel.close' };
        case 'j': return { command: 'cursor.down' };
        case 'k': return { command: 'cursor.up' };
        case 'Enter': return { command: 'project.item.open' };
        case 'e': return { command: 'project.item.edit' };
      }
    }
    if (context === 'projects2') {
      if (k === 'v') return { command: 'project.display', args: { mode: 'next' } };
      if (k === 'Tab' && !e.shiftKey) return { command: state.panel ? 'panel.focus' : 'panel.toggle' };
    }
    if ((k === 'f' || k === 'F') && HINTS_F.includes(context)) {
      return { command: 'hints.start', ...(k === 'F' ? { args: { split: true } } : {}), ...(k === 'f' && F_NOTICE.includes(context) ? { notice: true } : {}) };
    }
    return null;
  }

  private afterCtrlW(k: string, context: NavContext, state: NavState): NavResult | null {
    if (k === 'P' && PANEL_TOGGLE.includes(context)) return { command: 'panel.toggle' };
    if ((k === 'L' || k === 'H') && state.panel && PANEL_DOCK.includes(context)) return { command: 'panel.dock', args: { side: k === 'L' ? 'right' : 'left' } };
    if (k === 'N' && WIN_N.includes(context)) return { command: 'window.new' };
    if (k === 'T' && WIN_T.includes(context)) return { command: 'window.open.note' };
    return null;
  }
}
