// Pane-local back/forward history (SPEC-NAVEGACAO §1): a list of entries
// and a cursor, like a browser tab. Pure: the controller (views/vault/
// nav.svelte.ts) owns one per pane and turns entries into pane state.
// Entries are addresses, never text. Held to spec/vectors/nav.

export const HISTORY_LIMIT = 100;

export interface NavEntry<D = unknown> {
  /** Identity of the address (book + target): equal keys dedupe. */
  key: string;
  /** Display title (history list, debugging). */
  title: string;
  /** Last mode shown for the target (reader | live | source | …). */
  mode?: string | null;
  /** Scroll anchor / fraction 0..1 and cursor, restored on return. */
  scroll?: number | null;
  cursor?: unknown;
  /** What the client needs to reopen it (vault, note, tab, app…). */
  data?: D;
}

export type MoveResult<D> =
  | { moved: true; entry: NavEntry<D>; skipped: number }
  | { moved: false; edge: 'start' | 'end' | null; skipped: number };

export class NavHistory<D = unknown> {
  entries: NavEntry<D>[] = [];
  index = -1;

  constructor(private limit = HISTORY_LIMIT) {}

  get current(): NavEntry<D> | null {
    return this.entries[this.index] ?? null;
  }
  get canBack(): boolean {
    return this.index > 0;
  }
  get canForward(): boolean {
    return this.index >= 0 && this.index < this.entries.length - 1;
  }
  get length(): number {
    return this.entries.length;
  }

  /** A navigation that replaces what the pane shows. Equal to the
   *  current entry: it replaces it (updates scroll / cursor); from the
   *  middle of the list the entries ahead are dropped. */
  push(e: NavEntry<D>): void {
    const cur = this.current;
    if (cur && cur.key === e.key) {
      this.entries[this.index] = { ...cur, ...e, mode: e.mode ?? cur.mode };
      return;
    }
    this.entries.length = this.index + 1;
    this.entries.push(e);
    if (this.entries.length > this.limit) this.entries.shift();
    this.index = this.entries.length - 1;
  }

  /** Switching Reading / Live / Source updates the entry, never stacks. */
  setMode(mode: string): void {
    const cur = this.current;
    if (cur) this.entries[this.index] = { ...cur, mode };
  }

  /** Remember where the reader is (called before leaving the entry). */
  remember(scroll: number | null, cursor?: unknown): void {
    const cur = this.current;
    if (cur) this.entries[this.index] = { ...cur, scroll, ...(cursor !== undefined ? { cursor } : {}) };
  }

  back(stale: (e: NavEntry<D>) => boolean = () => false): MoveResult<D> {
    return this.move(-1, stale);
  }
  forward(stale: (e: NavEntry<D>) => boolean = () => false): MoveResult<D> {
    return this.move(1, stale);
  }

  private move(dir: 1 | -1, stale: (e: NavEntry<D>) => boolean): MoveResult<D> {
    let i = this.index + dir;
    let skipped = 0;
    while (i >= 0 && i < this.entries.length && stale(this.entries[i])) {
      skipped++;
      i += dir;
    }
    if (i < 0 || i >= this.entries.length) {
      // Nothing usable that way: stay (no wrap). The edge is only
      // reported when no entry was skipped (else the notice is "stale").
      const atEdge = this.index + dir < 0 || this.index + dir >= this.entries.length;
      return { moved: false, edge: skipped === 0 && atEdge ? (dir < 0 ? 'start' : 'end') : null, skipped };
    }
    this.index = i;
    return { moved: true, entry: this.entries[i], skipped };
  }

  /** A split starts with a copy truncated to the current entry. */
  copyForSplit(): NavHistory<D> {
    const h = new NavHistory<D>(this.limit);
    h.entries = this.entries.slice(0, this.index + 1).map((e) => ({ ...e }));
    h.index = h.entries.length - 1;
    return h;
  }

  /** Drop entries whose target is gone (deleted note, revoked book). */
  prune(alive: (e: NavEntry<D>) => boolean): void {
    const cur = this.current;
    const kept: NavEntry<D>[] = [];
    let idx = -1;
    this.entries.forEach((e, i) => {
      if (!alive(e)) return;
      if (kept.length && kept[kept.length - 1].key === e.key) {
        if (i <= this.index) idx = kept.length - 1;
        return;
      }
      kept.push(e);
      if (i <= this.index) idx = kept.length - 1;
    });
    this.entries = kept;
    this.index = kept.length ? Math.max(0, idx) : -1;
    if (cur && this.current && this.current.key !== cur.key && kept.length) this.index = Math.min(this.index, kept.length - 1);
  }

  toJSON(): { entries: NavEntry<D>[]; index: number } {
    return { entries: this.entries, index: this.index };
  }

  static from<D>(v: unknown, limit = HISTORY_LIMIT): NavHistory<D> | null {
    const o = v as { entries?: unknown; index?: unknown } | null;
    if (!o || !Array.isArray(o.entries) || typeof o.index !== 'number') return null;
    const entries = o.entries.filter((e): e is NavEntry<D> => !!e && typeof (e as NavEntry).key === 'string' && typeof (e as NavEntry).title === 'string');
    if (entries.length !== o.entries.length || o.index < 0 || o.index >= entries.length) return null;
    const h = new NavHistory<D>(limit);
    h.entries = entries.slice(-limit);
    h.index = Math.min(o.index, h.entries.length - 1);
    return h;
  }
}
