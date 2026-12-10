// Board keyboard model (SPEC-PARTE2 §5), pure and DOM-free.
//
// The view feeds key events plus the visible shape of the board (cards
// per lane, after filtering) and gets an action back. Indices are in
// the visible space; the view maps them to real cards.
//
//   h/l ←/→   previous/next column      j/k ↓/↑  next/previous card
//   gg / G    first / last card         H/L      move card to prev/next column
//   J/K       move card down/up         a        new card at end of column
//   o / O     new card below / above    A        new column
//   Enter / i edit card inline          x        advance the next task (E16; no tasks: toggle done)
//   dd        delete card (confirm)     /        filter
//   r         rename column             < / >    move column left/right
//   u / C-r   undo / redo               Esc      clear pending / filter
//   gt        as x   X cancel   m m pick  gS       status picker        md       card metadata: due date
//   .         repeat the last change (H/L/J/K, x / gt, dd, < / >) at the cursor

export interface KanbanCursor {
  lane: number;
  /** -1 when the lane has no (visible) cards. */
  card: number;
}

export type KanbanKeyAction =
  | { kind: 'cursor'; cursor: KanbanCursor }
  | { kind: 'moveCard'; toLane: number; toIndex: number }
  | { kind: 'newCard'; lane: number; index: number }
  | { kind: 'newLane' }
  | { kind: 'edit' }
  | { kind: 'toggle' }
  /** E16 (SPEC-QUADRO-VIVO §12): advance the card's next task; a card
   *  without tasks keeps concluir/reabrir. */
  | { kind: 'advance' }
  /** `X`: cancel (or reopen) the card's next task. */
  | { kind: 'cancel' }
  /** `m` (Reading) / `m m` (Edit): the flow-aware lane picker. */
  | { kind: 'pick' }
  /** `gS`: the status picker on the focused card (SPEC-PROJECTS §2.3). */
  | { kind: 'status' }
  /** `m*` (SPEC-KEYMAP `board.card.meta`): open the card's details at a field. */
  | { kind: 'meta'; field: 'due' }
  | { kind: 'delete' }
  | { kind: 'filter' }
  | { kind: 'rename' }
  | { kind: 'moveLane'; toIndex: number }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'escape' };

export interface KeyLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

/** Shift+arrows move the focused card like H/J/K/L (Reading and Edit). */
const SHIFT_MOVE: Record<string, string> = { ArrowLeft: 'H', ArrowRight: 'L', ArrowDown: 'J', ArrowUp: 'K' };

export function clampCursor(c: KanbanCursor, shape: readonly number[]): KanbanCursor {
  if (!shape.length) return { lane: 0, card: -1 };
  const lane = Math.max(0, Math.min(c.lane, shape.length - 1));
  const n = shape[lane];
  return { lane, card: n === 0 ? -1 : Math.max(0, Math.min(c.card < 0 ? 0 : c.card, n - 1)) };
}

/** Actions `.` repeats (vim's last change). */
const REPEATABLE = new Set<KanbanKeyAction['kind']>(['moveCard', 'toggle', 'advance', 'cancel', 'delete', 'moveLane']);

export class KanbanKeys {
  /** Pending prefix (`d`, `g`) or null. */
  pending: string | null = null;
  /** The keys of the last change (`.` replays them at the cursor). */
  private last: KeyLike[] | null = null;
  /** The card each column had when the cursor last left it (h/l restore it). */
  private memory = new Map<number, number>();
  /** Keys fed since the pending prefix began (`d` of `dd`, `g` of `gt`). */
  private prefix: KeyLike[] = [];

  reset(): void {
    this.pending = null;
    this.prefix = [];
  }

  feed(e: KeyLike, cursor: KanbanCursor, shape: readonly number[]): KanbanKeyAction | null {
    if (e.key === '.' && !this.pending && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // `.`: the last change again, from the cursor as it is now.
      const keys = this.last;
      if (!keys) return null;
      let a: KanbanKeyAction | null = null;
      for (const k of keys) a = this.step(k, cursor, shape);
      this.reset();
      return a && REPEATABLE.has(a.kind) ? a : null;
    }
    const before = this.prefix;
    const a = this.step(e, cursor, shape);
    this.prefix = this.pending ? [...before, e] : [];
    if (a && REPEATABLE.has(a.kind)) this.last = [...before, e].map(({ key, shiftKey }) => ({ key, shiftKey }));
    return a;
  }

  /** h/l: the neighbouring column at the card it had when we left it, else the same index. */
  private hop(cur: KanbanCursor, d: number, shape: readonly number[]): KanbanKeyAction {
    const to = Math.max(0, Math.min(cur.lane + d, shape.length - 1));
    if (to === cur.lane) return { kind: 'cursor', cursor: cur };
    if (cur.card >= 0) this.memory.set(cur.lane, cur.card);
    const card = this.memory.get(to) ?? cur.card;
    return { kind: 'cursor', cursor: clampCursor({ lane: to, card }, shape) };
  }

  private step(e: KeyLike, cursor: KanbanCursor, shape: readonly number[]): KanbanKeyAction | null {
    if (e.metaKey || e.altKey) return null;
    const cur = clampCursor(cursor, shape);
    const lanes = shape.length;
    const n = lanes ? shape[cur.lane] : 0;
    const k = e.shiftKey && SHIFT_MOVE[e.key] ? SHIFT_MOVE[e.key] : e.key;

    if (e.ctrlKey) {
      this.pending = null;
      return k === 'r' ? { kind: 'redo' } : null;
    }

    const p = this.pending;
    this.pending = null;
    if (p === 'd') return k === 'd' && cur.card >= 0 ? { kind: 'delete' } : null;
    if (p === 'g') {
      if (k === 'g') return n ? { kind: 'cursor', cursor: { lane: cur.lane, card: 0 } } : null;
      if (k === 'S' && cur.card >= 0) return { kind: 'status' };
      return k === 't' && cur.card >= 0 ? { kind: 'advance' } : null;
    }
    if (p === 'm') return k === 'd' && cur.card >= 0 ? { kind: 'meta', field: 'due' } : k === 'm' && cur.card >= 0 ? { kind: 'pick' } : null;

    switch (k) {
      case 'h':
      case 'ArrowLeft':
        return lanes ? this.hop(cur, -1, shape) : null;
      case 'l':
      case 'ArrowRight':
        return lanes ? this.hop(cur, 1, shape) : null;
      case 'j':
      case 'ArrowDown':
        return n ? { kind: 'cursor', cursor: { lane: cur.lane, card: Math.min(n - 1, cur.card + 1) } } : null;
      case 'k':
      case 'ArrowUp':
        return n ? { kind: 'cursor', cursor: { lane: cur.lane, card: Math.max(0, cur.card - 1) } } : null;
      case 'G':
        return n ? { kind: 'cursor', cursor: { lane: cur.lane, card: n - 1 } } : null;
      case 'g':
        this.pending = 'g';
        return null;
      case 'H':
        if (cur.card < 0 || cur.lane === 0) return null;
        return { kind: 'moveCard', toLane: cur.lane - 1, toIndex: Math.min(cur.card, shape[cur.lane - 1]) };
      case 'L':
        if (cur.card < 0 || cur.lane >= lanes - 1) return null;
        return { kind: 'moveCard', toLane: cur.lane + 1, toIndex: Math.min(cur.card, shape[cur.lane + 1]) };
      case 'J':
        if (cur.card < 0 || cur.card >= n - 1) return null;
        return { kind: 'moveCard', toLane: cur.lane, toIndex: cur.card + 1 };
      case 'K':
        if (cur.card <= 0) return null;
        return { kind: 'moveCard', toLane: cur.lane, toIndex: cur.card - 1 };
      case 'a':
        return lanes ? { kind: 'newCard', lane: cur.lane, index: n } : { kind: 'newLane' };
      case 'o':
        return lanes ? { kind: 'newCard', lane: cur.lane, index: cur.card < 0 ? 0 : cur.card + 1 } : { kind: 'newLane' };
      case 'O':
        return lanes ? { kind: 'newCard', lane: cur.lane, index: Math.max(0, cur.card) } : { kind: 'newLane' };
      case 'A':
        return { kind: 'newLane' };
      case 'Enter':
      case 'i':
        return cur.card >= 0 ? { kind: 'edit' } : null;
      case 'x':
        return cur.card >= 0 ? { kind: 'advance' } : null;
      case 'X':
        return cur.card >= 0 ? { kind: 'cancel' } : null;
      case 'm':
        if (cur.card < 0) return null;
        this.pending = 'm';
        return null;
      case 'd':
        if (cur.card < 0) return null;
        this.pending = 'd';
        return null;
      case '/':
        return { kind: 'filter' };
      case 'r':
        return lanes ? { kind: 'rename' } : null;
      case '<':
        return cur.lane > 0 ? { kind: 'moveLane', toIndex: cur.lane - 1 } : null;
      case '>':
        return cur.lane < lanes - 1 ? { kind: 'moveLane', toIndex: cur.lane + 1 } : null;
      case 'u':
        return { kind: 'undo' };
      case 'Escape':
        return { kind: 'escape' };
    }
    return null;
  }
}
