// SPEC-KEYMAP §4.10 / SPEC-NAVEGACAO: the keys that navigate history,
// start hint mode, drive the side panel and open windows, as one pure
// resolver. The shell, the editor and the project view feed their
// keydowns here; the vector test (nav-keys.vectors.test.ts) holds it to
// spec/vectors/keymap. DOM-free.

export type NavContext =
  | 'reader' | 'preview' | 'explorer' | 'board.read' | 'board.edit' | 'canvas.read' | 'canvas.edit' | 'home'
  | 'projects2' | 'project' | 'calendar' | 'settings' | 'books' | 'books.overview' | 'panel' | 'editor.normal' | 'editor.visual'
  // the conversation sheet of a note while it has the keyboard (SPEC-QUADRO-VIVO §10.5)
  | 'comments';

export type NavCommandId =
  | 'nav.back' | 'nav.forward' | 'hints.start' | 'window.new' | 'window.open.note'
  | 'panel.toggle' | 'panel.focus' | 'panel.close' | 'panel.dock' | 'panel.zoom'
  // a window move out of the panel (SPEC-NAVEGACAO-PROJETOS §3.2): the neighbour pane
  | 'pane.focus'
  // a key the focused panel does not bind: consumed with a shake, never passed to the board
  | 'refuse'
  | 'cursor.down' | 'cursor.up' | 'project.item.open' | 'project.item.edit'
  // the panel's rows (SPEC-QUADRO-VIVO §11, §12, E18)
  | 'task.cycle' | 'task.cancel' | 'task.recurrence.edit' | 'comment.resolve.toggle' | 'comment.reply' | 'comment.expand' | 'comment.new' | 'comment.send'
  | 'project.item.toggle' | 'issue.release' | 'issue.props.toggle' | 'link.item.add' | 'link.item.open' | 'link.item.copy' | 'link.item.retitle' | 'link.item.remove' | 'history.undo' | 'history.redo' | 'explorer.open'
  // the quiet note (SPEC-KEYMAP §4.12)
  | 'comment.sheet.toggle' | 'comment.sheet.close' | 'comment.back' | 'comment.compose.leave' | 'cursor.top' | 'cursor.bottom' | 'help.open'
  // the panel body reads first (SPEC-KEYMAP §4.13)
  | 'panel.body.read';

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
  /** Panel: the kind of the row under the cursor (scopes x, X, r, Enter). */
  row?: 'field' | 'task' | 'body' | 'comment' | 'link';
  /** Panel / sheet: the comment composer has the keyboard (it swallows keys). */
  composer?: boolean;
  /** Editor: it is the panel's body editor (Esc in idle Normal reads again). */
  in_panel?: boolean;
  /** Project body: a visual selection is active (it clears before the panel closes). */
  selection?: boolean;
  /** Where the panel is docked (SPEC-NAVEGACAO-PROJETOS §3.2): it is the window on that side. */
  dock?: 'left' | 'right' | 'bottom';
  /** The panel is full screen (`Ctrl-w z`): no window beside it. */
  zoom?: boolean;
}

type Dir = 'left' | 'right' | 'down' | 'up';
const DIR_OF: Record<string, Dir> = { h: 'left', l: 'right', j: 'down', k: 'up' };
/** The side the panel's body lies on, seen from the panel. */
const BODY_SIDE: Record<'left' | 'right' | 'bottom', Dir> = { right: 'left', left: 'right', bottom: 'up' };
/** The side the panel lies on, seen from its body. */
const PANEL_SIDE: Record<'left' | 'right' | 'bottom', Dir> = { right: 'right', left: 'left', bottom: 'down' };

/**
 * A window move (`Ctrl-w h/j/k/l`, `Ctrl-h/j/k/l`) with the docked panel
 * as the window on its side (SPEC-NAVEGACAO-PROJETOS §3.2). From the panel
 * (or its body editor): toward its body → `panel.focus`, else the neighbour
 * pane beyond it; full screen refuses `h` / `l`. From the body: toward the
 * open panel → `panel.focus`, else null (the shell's pane keys).
 */
export function spatialMove(key: string, context: NavContext, state: NavState): NavResult | null {
  const dir = DIR_OF[key];
  if (!dir) return null;
  const dock = state.dock ?? 'right';
  const inPanel = context === 'panel' || (context === 'editor.normal' && !!state.in_panel);
  if (inPanel) {
    if (state.zoom && (dir === 'left' || dir === 'right')) return REFUSE;
    if (!state.zoom && dir === BODY_SIDE[dock]) return { command: 'panel.focus' };
    return { command: 'pane.focus', args: { dir } };
  }
  if (context === 'projects2' && state.panel && dir === PANEL_SIDE[dock]) return { command: 'panel.focus' };
  return null;
}

export type KeyLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'> & { shiftKey?: boolean };

const EDITOR: readonly NavContext[] = ['editor.normal', 'editor.visual'];
const isEditor = (c: NavContext) => EDITOR.includes(c);
const WIN_N: readonly NavContext[] = ['reader', 'preview', 'editor.normal', 'board.read', 'board.edit', 'canvas.read', 'canvas.edit', 'home', 'projects2'];
const WIN_T: readonly NavContext[] = ['reader', 'preview', 'editor.normal', 'board.read', 'board.edit', 'canvas.read', 'canvas.edit'];
const PANEL_TOGGLE: readonly NavContext[] = ['projects2', 'project', 'board.read', 'board.edit', 'panel'];
const PANEL_DOCK: readonly NavContext[] = ['projects2', 'board.read', 'board.edit', 'panel'];
const HINTS_F: readonly NavContext[] = ['reader', 'preview', 'explorer', 'board.read', 'canvas.read', 'home', 'books', 'books.overview', 'settings', 'panel', 'project', 'projects2', 'calendar', 'comments'];
/** `Space v c` opens / closes the conversation sheet; `Space v p` the properties grid. */
const SHEET_V: readonly NavContext[] = ['panel', 'reader', 'preview', 'editor.normal', 'comments'];
const PROPS_V: readonly NavContext[] = ['panel', 'reader', 'editor.normal'];
/** `f` is page-down-free hints here but the old key is worth a hint. */
const F_NOTICE: readonly NavContext[] = ['reader', 'board.read', 'canvas.read'];

export const NAV_CHORD_MS = 800;
const REFUSE: NavResult = { command: 'refuse' };

export class NavKeymap {
  private prefix: 'space' | 'space.w' | 'space.t' | 'space.v' | 'ctrl-w' | 'g' | 'bracket' | 'd' | null = null;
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
  private arm(p: 'space' | 'space.w' | 'space.t' | 'space.v' | 'ctrl-w' | 'g' | 'bracket' | 'd'): NavResult {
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

    // The comment composer: every key is text but the send chord.
    if ((context === 'panel' || context === 'comments') && state.composer) {
      if (k === 'Enter' && (e.metaKey || e.ctrlKey) && !e.altKey) return { command: 'comment.send' };
      if (context === 'comments' && k === 'Escape') return { command: 'comment.compose.leave' };
      return null;
    }
    // `d d` on an issue link chip removes it (SPEC-PROJECTS §3.4).
    if (p === 'd') return k === 'd' && context === 'panel' && state.row === 'link' ? { command: 'link.item.remove' } : null;
    // In the panel only the ruler's `g a` refuses; other `g` keys are the shell's (§3.1).
    if (p === 'g') return k === 'g' && context === 'comments' ? { command: 'cursor.top' } : context === 'panel' && k === 'a' ? REFUSE : null;
    // The focused panel owns its keys (SPEC-NAVEGACAO-PROJETOS §3.1): `]c`, `g a` … are the board's.
    if (p === 'bracket') return REFUSE;

    if (p === 'ctrl-w') return this.afterCtrlW(k, context, state);
    if (p === 'space') {
      if (k === '[') return { command: 'nav.back' };
      if (k === ']') return { command: 'nav.forward' };
      if (k === 'w') return this.arm('space.w');
      // SPEC-QUADRO-VIVO §12: `Space t c` / `Space t r` on a panel task row.
      if (k === 't' && context === 'panel' && state.row === 'task') return this.arm('space.t');
      // SPEC-KEYMAP §4.12: `Space v c` the conversations, `Space v p` the properties grid.
      if (k === 'v' && (SHEET_V.includes(context) || PROPS_V.includes(context))) return this.arm('space.v');
      if (isEditor(context) && k === 'h') return { command: 'hints.start' };
      if (isEditor(context) && k === 'H') return { command: 'hints.start', args: { split: true } };
      return null;
    }
    if (p === 'space.v') {
      if (k === 'p' && PROPS_V.includes(context)) return { command: 'issue.props.toggle' };
      if (k === 'c' && SHEET_V.includes(context)) return { command: 'comment.sheet.toggle' };
      return null;
    }
    if (p === 'space.t') {
      if (k === 'c') return { command: 'task.cancel' };
      if (k === 'r') return { command: 'task.recurrence.edit' };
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
      // `Ctrl-h/j/k/l` = `Ctrl-w h/j/k/l` around the panel (§3.2; the editor keeps vim's).
      if (ctrl && !e.shiftKey && !isEditor(context)) {
        const m = spatialMove(k, context, state);
        if (m) return m;
      }
      if (ctrl && !e.shiftKey && k === 'r' && context === 'panel') return { command: 'history.redo' };
      return null;
    }

    // Plain keys.
    // SPEC-KEYMAP §4.13: Esc in the panel's editor (idle Normal) reads again.
    if (k === 'Escape' && context === 'editor.normal' && state.in_panel) return { command: 'panel.body.read' };
    if (k === ' ' && !e.shiftKey && (isEditor(context) || context !== 'explorer')) return this.arm('space');
    if (context === 'panel') {
      const row = state.row;
      // An issue's link chip (SPEC-PROJECTS §3.4): open, copy, retitle, add, `d d` remove.
      if (row === 'link' && !e.shiftKey) {
        switch (k) {
          case 'Enter': return { command: 'link.item.open' };
          case 'y': return { command: 'link.item.copy' };
          case 'e': return { command: 'link.item.retitle' };
          case 'a': return { command: 'link.item.add' };
          case 'd': return this.arm('d');
        }
      }
      switch (k) {
        case 'Tab': return { command: 'panel.focus' };
        case 'Escape':
        case 'q': return { command: 'panel.close' };
        case 'j': return { command: 'cursor.down' };
        case 'k': return { command: 'cursor.up' };
        case 'Enter': return { command: row === 'comment' ? 'comment.expand' : row === 'body' ? 'project.item.edit' : 'project.item.open' };
        case 'e': return { command: 'project.item.edit' };
        // SPEC-KEYMAP §4.13: the body row enters its editor in Insert, as vim.
        case 'i': return row === 'body' ? { command: 'project.item.edit', args: { mode: 'insert' } } : null;
        case 'a': return row === 'body' ? { command: 'project.item.edit', args: { mode: 'append' } } : null;
        case 'x':
          if (row === 'task') return { command: 'task.cycle' };
          if (row === 'comment') return { command: 'comment.resolve.toggle' };
          if (row === 'field') return { command: 'project.item.toggle' };
          return null;
        case 'X': return row === 'task' ? { command: 'task.cancel' } : null;
        case 'r':
          if (row === 'comment') return { command: 'comment.reply' };
          if (row === 'field') return { command: 'issue.release' };
          return null;
        case 'C': return { command: 'comment.new' };
        case 'u': return { command: 'history.undo' };
        case '-': return { command: 'explorer.open' };
        case 'g':
        case '[':
        case ']': return this.arm(k === 'g' ? 'g' : 'bracket');
      }
      if (/^[hlHLv0-9]$/.test(k)) return REFUSE;
    }
    if (context === 'comments') {
      switch (k) {
        case 'j': return { command: 'cursor.down' };
        case 'k': return { command: 'cursor.up' };
        case 'g': return this.arm('g');
        case 'G': return { command: 'cursor.bottom' };
        case 'Enter':
        case 'l': return { command: 'comment.expand' };
        case 'h':
        case 'Backspace': return { command: 'comment.back' };
        case 'x': return { command: 'comment.resolve.toggle' };
        case 'r': return { command: 'comment.reply' };
        case 'C': return { command: 'comment.new' };
        case 'u': return { command: 'history.undo' };
        case '?': return { command: 'help.open' };
        case 'Escape': return { command: 'comment.sheet.close' };
      }
    }
    // The reader's `C` comments (the editor keeps vim's change-to-end).
    if (k === 'C' && context === 'reader') return { command: 'comment.new' };
    if (context === 'projects2') {
      // `S-Tab` is `Tab` (SPEC-NAVEGACAO-PROJETOS §3.2).
      if (k === 'Tab') return { command: state.panel ? 'panel.focus' : 'panel.toggle' };
      // The Esc ladder (§3.3): the selection first (the view's), then the panel.
      if (k === 'Escape' && state.panel && !state.selection) return { command: 'panel.close' };
    }
    // Board Reading: Tab is the panel (it was a cursor.down alias; j stays).
    if (context === 'board.read' && k === 'Tab' && !e.shiftKey) return { command: state.panel ? 'panel.focus' : 'panel.toggle' };
    if ((k === 'f' || k === 'F') && HINTS_F.includes(context)) {
      return { command: 'hints.start', ...(k === 'F' ? { args: { split: true } } : {}), ...(k === 'f' && F_NOTICE.includes(context) ? { notice: true } : {}) };
    }
    return null;
  }

  private afterCtrlW(k: string, context: NavContext, state: NavState): NavResult | null {
    if (k === 'P' && PANEL_TOGGLE.includes(context)) return { command: 'panel.toggle' };
    // SPEC-QUADRO-VIVO §11: the vim "zoom this window" key, on the panel.
    if (k === 'z' && context === 'panel') return { command: 'panel.zoom' };
    if ((k === 'L' || k === 'H') && state.panel && PANEL_DOCK.includes(context)) return { command: 'panel.dock', args: { side: k === 'L' ? 'right' : 'left' } };
    if (k === 'N' && WIN_N.includes(context)) return { command: 'window.new' };
    if (k === 'T' && WIN_T.includes(context)) return { command: 'window.open.note' };
    return spatialMove(k, context, state);
  }
}
