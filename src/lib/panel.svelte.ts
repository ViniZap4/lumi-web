// The floating side panel (SPEC-NAVEGACAO §4): one per window, shared by
// the project view (opens it, feeds it the cursor's issue), the shell
// (Ctrl-w P/L/H, Esc) and the panel component. State only; the panel is
// not a history entry and not part of the saved layout.

export type PanelDock = 'right' | 'left';
export interface PanelItem {
  vault: string;
  noteID: string;
  path: string;
  title: string;
  /** A Kanban note's card (not a note of its own): the board answers
   *  with the card detail's props, bound to its own live text. */
  card?: { key: string; props: () => Record<string, unknown> | null };
}
/** What the focused view offers: the item under its cursor. */
export interface PanelSource {
  current(): PanelItem | null;
  /** Put the keyboard back on the board / list. */
  focusBack(): void;
  /** The pane that owns the view: the panel docks inside it
   *  (SPEC-NAVEGACAO-PROJETOS §3.2), else it docks to the window. */
  host?(): HTMLElement | null;
}

/** The window side the panel takes (SPEC-NAVEGACAO-PROJETOS §3.2, keymap state `dock`). */
export type PanelSide = PanelDock | 'bottom';


const DOCK_KEY = 'lumi.panel.dock';
const WIDTH_KEY = 'lumi.panel.width';

function read(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}

class PanelState {
  item = $state.raw<PanelItem | null>(null);
  /** The panel holds the keyboard (else the board does). */
  focused = $state(false);
  dock = $state<PanelDock>(read(DOCK_KEY) === 'left' ? 'left' : 'right');
  /** Remembered width in px (0 = the default 38 %). */
  width = $state(Number(read(WIDTH_KEY)) || 0);
  source: PanelSource | null = null;
  /** Bumped by `e` / `i` / `a` / the pencil in the panel: its body opens
   *  for editing (SPEC-QUADRO-VIVO §11 "Reading first"); `bodyMode` is how
   *  the editor starts (vim Normal, Insert before / after the caret). */
  bodyEdit = $state(0);
  bodyMode: 'normal' | 'insert' | 'append' = 'normal';
  editBody(mode: 'normal' | 'insert' | 'append' = 'normal'): void {
    this.bodyMode = mode;
    this.bodyEdit++;
  }
  /** Bumped by `C` (comment.new): the panel opens its conversation composer. */
  compose = $state(0);
  /** The panel's own width on screen (px), measured by the panel: boards
   *  inset their viewport by it (SPEC-QUADRO-VIVO §11, LUMI-250). */
  shownWidth = $state(0);
  /** Full screen (SPEC-QUADRO-VIVO §11, LUMI-291): the panel fills the
   *  window's content area as the note (`Ctrl-w z`, the expand button). */
  zoomed = $state(false);
  /** Narrow window: the panel is a bottom sheet (set by the panel). */
  sheet = $state(false);

  get open(): boolean {
    return !!this.item;
  }

  /** Where the panel is: the window on that side of its body (§3.2). */
  get side(): PanelSide {
    return this.sheet ? 'bottom' : this.dock;
  }

  /** `Ctrl-w` toward the open panel from its body: the panel takes the keyboard. */
  focusIn(): void {
    if (this.item) this.focused = true;
  }

  show(item: PanelItem, focus = true): void {
    this.item = item;
    this.focused = focus;
  }

  /** Cursor moved on the board: the panel previews the selection. */
  follow(item: PanelItem | null): void {
    if (!this.item || !item || (item.path === this.item.path && item.card?.key === this.item.card?.key)) return;
    this.item = item;
  }

  close(): void {
    if (!this.item) return;
    this.item = null;
    this.focused = false;
    this.zoomed = false;
    this.source?.focusBack();
  }

  /** `Tab` / `Ctrl-w P`: open on the cursor's item, or close. */
  toggle(): void {
    if (this.item) return this.close();
    const it = this.source?.current();
    if (it) this.show(it);
  }

  /** `Tab` with the panel open: focus moves between board and panel. */
  swapFocus(): void {
    if (!this.item) return;
    this.focused = !this.focused;
    if (!this.focused) this.source?.focusBack();
  }

  /** `Ctrl-w z` / the expand button: full screen on and off. */
  setZoom(on: boolean): void {
    if (on && !this.item) return;
    this.zoomed = on;
    if (on) this.focused = true;
  }

  setDock(side: PanelDock): void {
    this.dock = side;
    try {
      localStorage.setItem(DOCK_KEY, side);
    } catch {
      /* storage unavailable */
    }
  }

  setWidth(px: number): void {
    this.width = Math.round(Math.min(560, Math.max(360, px)));
    try {
      localStorage.setItem(WIDTH_KEY, String(this.width));
    } catch {
      /* storage unavailable */
    }
  }
}

export const panel = new PanelState();
