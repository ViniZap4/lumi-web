// The people on a kanban note (docs/CRDT-CLIENT-PROTOCOL.md §4.5, `at` v
// "board"): which card this person is on or drags, the others drawn over the
// board, and a word when two people moved the same card. Lazy chunk, loaded
// once the note is live. The note's own socket; nothing here edits the text.

import PeerDiscs from '../../components/presence/PeerDiscs.svelte';
import { DONE_MS, occurrenceRefs, publishAt, quietEcho, takeAt, type BoardAt, type LiveAwareness, type LiveProvider } from '../live-presence.ts';
import { hash } from '../ops/core.ts';
import { PeerBoard, type PeerItem } from '../presence-board.svelte.ts';
import { fmt } from '../i18n/core.svelte.ts';
import t from '../i18n/catalog/presence.ts';
import type { KanbanBoard, KanbanCard } from './board-parse.ts';

/** A move of mine that changes again within this is worth a word. */
const WATCH_MS = 10_000;

export interface BoardSource {
  root(): HTMLElement;
  board(): KanbanBoard;
  /** The cards on screen, by lane, with their keys. */
  lanes(): readonly { cards: readonly { key: string; card: KanbanCard }[] }[];
  /** The card under the cursor, open or being edited. */
  on(): { key: string; edit: boolean } | null;
  /** A card in the hand, over a slot (index without the card itself). */
  drag(): { key: string; lane: number; index: number } | null;
  say(msg: string): void;
}

type Drag = NonNullable<BoardAt['drag']>;
interface Place {
  lane: number;
  index: number;
}
interface Refs {
  of: KanbanBoard;
  cards: Map<KanbanCard, string>;
  byRef: Map<string, KanbanCard>;
  cols: string[];
}

export class BoardLive {
  readonly Discs = PeerDiscs;
  private readonly awareness: LiveAwareness;
  private readonly peers: PeerBoard<string>;
  private done = $state.raw<Drag | null>(null);
  private doneTimer: ReturnType<typeof setTimeout> | null = null;
  private known: Refs | null = null;
  /** Where each card was, for one whose text just changed. */
  private places = new Map<string, Place>();
  private mine: { raw: string; copies: number; lane: string; title: string; until: number } | null = null;
  private readonly stops: Array<() => void> = [];

  constructor(
    provider: LiveProvider,
    private readonly src: BoardSource,
  ) {
    quietEcho(provider);
    const awareness = (this.awareness = provider.awareness);
    const root = src.root();
    this.peers = new PeerBoard(awareness, { v: 'board', root, keep: true, find: (r) => this.find(r), item: (k) => this.item(k), column: (c) => this.column(c) });
    const take = () => {
      takeAt(awareness, this);
      this.publish();
    };
    root.addEventListener('pointerdown', take, true);
    root.addEventListener('focusin', take);
    this.stops.push(
      () => root.removeEventListener('pointerdown', take, true),
      () => root.removeEventListener('focusin', take),
      $effect.root(() => {
        $effect(() => this.publish());
        $effect(() => {
          this.src.lanes();
          this.peers.refresh();
        });
        $effect(() => this.look(this.src.board()));
      }),
    );
  }

  get people() {
    return this.peers.people;
  }

  // ---- refs --------------------------------------------------------------------

  private refs(): Refs {
    const b = this.src.board();
    if (this.known?.of === b) return this.known;
    const all = b.lanes.flatMap((l) => l.cards);
    const names = occurrenceRefs(all.map((c) => hash(b.text.slice(c.start, c.textEnd))));
    return (this.known = {
      of: b,
      cards: new Map(all.map((c, i) => [c, names[i]!])),
      byRef: new Map(all.map((c, i) => [names[i]!, c])),
      cols: occurrenceRefs(b.lanes.map((l) => hash(l.title))),
    });
  }

  private vm(key: string): { key: string; card: KanbanCard } | null {
    for (const l of this.src.lanes()) for (const c of l.cards) if (c.key === key) return c;
    return null;
  }
  private refOf(key: string): string | undefined {
    const c = this.vm(key)?.card;
    return c && this.refs().cards.get(c);
  }

  // ---- what this person does -----------------------------------------------------

  /** What a drag to this slot is called, before the move changes the board. */
  slot(d: Place & { key: string }): Drag | null {
    const card = this.refOf(d.key);
    const col = this.refs().cols[d.lane];
    if (!card || !col) return null;
    const next = this.src.lanes()[d.lane]?.cards.filter((c) => c.key !== d.key)[d.index];
    const before = next && this.refs().cards.get(next.card);
    return { card, col, ...(before ? { before } : {}) };
  }

  /** The move is in the text: the ghost stays with the others until it gets
   *  to them. `null`: the move did not happen. */
  dropped(d: Drag | null): void {
    if (this.doneTimer) clearTimeout(this.doneTimer);
    this.doneTimer = d ? setTimeout(() => (this.done = null), DONE_MS) : null;
    this.done = d && { ...d, done: true };
    this.publish();
  }

  private publish(): void {
    const at: BoardAt = { v: 'board' };
    const hand = this.src.drag();
    const on = this.src.on();
    const drag = hand ? this.slot(hand) : this.done;
    const card = drag?.card ?? (on ? this.refOf(on.key) : undefined);
    if (card) at.card = card;
    if (card && on?.edit && !drag) at.edit = true;
    if (drag) at.drag = drag;
    publishAt(this.awareness, at, this);
  }

  // ---- what the others do ----------------------------------------------------------

  private find(ref: string): string | null {
    const card = this.refs().byRef.get(ref);
    if (!card) return null;
    for (const l of this.src.lanes()) for (const c of l.cards) if (c.card === card) return c.key;
    return null; // filtered out here
  }

  private item(key: string): PeerItem | null {
    const lanes = this.src.lanes();
    let c = this.vm(key);
    // Its text changed and the word of it is on the way: the same place.
    const was = c ? null : this.places.get(key);
    if (was) c = lanes[was.lane]?.cards[was.index] ?? null;
    if (!c) return null;
    const { lane, index } = c.card;
    this.places.set(key, { lane, index });
    const r = this.refs();
    const next = r.of.lanes[lane]?.cards[index + 1];
    return {
      title: c.card.text.split('\n', 1)[0]!,
      col: r.cols[lane] ?? null,
      next: (next && r.cards.get(next)) ?? null,
      el: this.src.root().querySelector<HTMLElement>(`[data-card-key="${CSS.escape(c.key)}"]`),
    };
  }

  private column(ref: string): HTMLElement | null {
    const i = this.refs().cols.indexOf(ref);
    return i < 0 ? null : this.src.root().querySelector<HTMLElement>(`[data-lane-index="${i}"] .kb-cards`);
  }

  // ---- two people, one card ----------------------------------------------------------

  private copies(b: KanbanBoard, raw: string): KanbanCard[] {
    return b.lanes.flatMap((l) => l.cards.filter((c) => c.raw.trimEnd() === raw));
  }

  /** This person moved a card: say so if somebody else's move meets it. */
  moved(b: KanbanBoard, card: KanbanCard): void {
    const raw = card.raw.trimEnd();
    this.mine = { raw, copies: this.copies(b, raw).length, lane: b.lanes[card.lane]?.title ?? '', title: card.text.split('\n', 1)[0]!, until: Date.now() + WATCH_MS };
  }

  private look(b: KanbanBoard): void {
    const m = this.mine;
    if (!m) return;
    if (Date.now() > m.until) return void (this.mine = null);
    const now = this.copies(b, m.raw);
    const at = [...new Set(now.map((c) => b.lanes[c.lane]?.title ?? ''))];
    if (now.length > m.copies) {
      // A move takes the text out and puts it back elsewhere: two at once
      // leave two cards. Which one stays is theirs to say, not ours.
      this.src.say(fmt(t.moved.both, { to: at.join(', ') }));
      this.mine = null;
    } else if (m.copies === 1 && now.length === 1 && at[0] !== m.lane) {
      this.src.say(fmt(t.moved.after, { key: m.title, to: at[0]! }));
      this.mine = null;
    }
  }
  /** Undone, or moved again, by this person. */
  forget(): void {
    this.mine = null;
  }

  destroy(): void {
    if (this.doneTimer) clearTimeout(this.doneTimer);
    for (const s of this.stops) s();
    publishAt(this.awareness, null, this);
    this.peers.destroy();
  }
}
