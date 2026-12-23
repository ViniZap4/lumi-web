// The people on a project (docs/CRDT-CLIENT-PROTOCOL.md §4.5, `at` v "project"):
// the room is the project note's own, whichever view is open. This says which
// view and issue this person is on and what they drag, and draws the others.
//
// Not everybody in that room can read every issue (restricted folders). An
// issue, a drag or a neighbour is named only while every known rule over it
// also covers the project note, and as a hash; rules that are not known now
// count as no.

import { untrack } from 'svelte';
import PeerDiscs from '../../components/presence/PeerDiscs.svelte';
import { books } from '../books.svelte.ts';
import { bindingOf } from '../editor-boot.ts';
import { loadFolderRules, onFolderRules, openToRoom, rulesKnown } from '../folder-rules.ts';
import { DONE_MS, issueRef, publishAt, takeAt, type LiveAwareness, type ProjectAt, type ProjectView } from '../live-presence.ts';
import { notes } from '../notes.svelte.ts';
import { PeerBoard, type PeerItem } from '../presence-board.svelte.ts';
import { joinRoom, type Joined } from '../presence-join.ts';
import { sync } from '../sync.svelte.ts';
import type { Row, ViewId } from './types.ts';

const VIEW: Record<ViewId, ProjectView> = { board: 'board', list: 'issues', tree: 'issues', cycle: 'sprint', roadmap: 'roadmap', reports: 'reports' };
/** Rules that could not be read are asked for again after this. */
const RULES_RETRY_MS = 15_000;

export interface Dragging {
  path: string;
  col: string;
  before?: string;
}

export interface ProjectSource {
  readonly vaultID: string;
  readonly noteID: string;
  readonly notePath: string;
  root(): HTMLElement;
  view(): ViewId;
  /** The issue under the cursor, or the one being edited. */
  issue(): { path: string; edit: boolean } | null;
  rows(): readonly Row[];
  noteIdOf(path: string): string | undefined;
  /** The columns of the board: their issues in the order shown. */
  columns(): ReadonlyMap<string, readonly string[]>;
}

export class ProjectLive {
  readonly Discs = PeerDiscs;
  private board = $state.raw<PeerBoard<string> | null>(null);
  private awareness = $state.raw<LiveAwareness | null>(null);
  private joined = $state.raw<Joined | null>(null);
  private drag = $state.raw<(Dragging & { done?: true }) | null>(null);
  /** The rules or a ref came in: judge again. */
  private rev = $state(0);
  private again = $state(0);
  private readonly refs = new Map<string, string>(); // note id → ref
  private readonly asked = new Set<string>();
  private byRef = new Map<string, string>(); // ref → path
  private byRefOf: readonly Row[] | null = null;
  private said = false;
  private doneTimer: ReturnType<typeof setTimeout> | null = null;
  private rulesTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly stops: Array<() => void> = [];

  constructor(private readonly src: ProjectSource) {
    const { vaultID } = src;
    this.stops.push(
      onFolderRules((v) => {
        if (v !== vaultID) return;
        this.rev++;
        // Withdrawn now, not when the page gets to it.
        this.publish();
        if (this.rulesTimer) clearTimeout(this.rulesTimer);
        this.rulesTimer = rulesKnown(vaultID) ? null : setTimeout(() => !rulesKnown(vaultID) && this.readRules(), RULES_RETRY_MS);
      }),
    );
    const root = src.root();
    const take = () => {
      takeAt(this.awareness, this);
      this.publish();
    };
    root.addEventListener('pointerdown', take, true);
    root.addEventListener('focusin', take);
    this.stops.push(() => {
      root.removeEventListener('pointerdown', take, true);
      root.removeEventListener('focusin', take);
    });
    this.stops.push(
      $effect.root(() => {
        // The room: again after a new sign-in, another account, another role.
        // Not each time the list of books is read and says the same.
        const noteID = $derived(src.noteID);
        const bound = $derived(bindingOf(vaultID));
        const readOnly = $derived(books.isReadOnly(vaultID));
        $effect(() => {
          void this.again;
          void readOnly;
          if (!bound) return;
          // What another account was told of the rules says nothing of this one.
          untrack(() => this.readRules());
          let gone = false;
          let mine: Joined | null = null;
          // What it reads on its way (the list of notes) is no reason to join again.
          const id = noteID;
          void untrack(() => joinRoom(vaultID, id))
            .catch(() => null)
            .then((j) => {
              if (gone) return j?.leave();
              if (!j) return;
              mine = j;
              this.joined = j;
              this.awareness = j.awareness;
              this.board = new PeerBoard(j.awareness, { v: 'project', root, find: (r) => this.find(r), item: (p) => this.item(p), column: (c) => this.column(c) });
            });
          return () => {
            gone = true;
            if (mine) publishAt(mine.awareness, null, this);
            this.said = false;
            this.board?.destroy();
            this.board = this.awareness = this.joined = null;
            mine?.leave();
          };
        });
        $effect(() => {
          if (this.joined?.over()) this.again++;
        });
        $effect(() => this.publish());
        // Other rows, another view: the marks find their place again.
        $effect(() => {
          void src.rows();
          void src.view();
          void src.columns();
          this.board?.refresh();
        });
        // Rules may have changed while the event stream was away.
        let was: string | undefined;
        $effect(() => {
          const b = books.bookForVault(vaultID);
          const now = b ? sync.feeds[books.accountKeyOf(b)]?.state : undefined;
          if (was && was !== 'open' && now === 'open') this.readRules();
          was = now;
        });
      }),
    );
  }

  /** The others in the room, for the header. */
  get people() {
    return this.board?.people ?? [];
  }

  private readRules(): void {
    const client = books.clientForVault(this.src.vaultID);
    if (client) void loadFolderRules(client, this.src.vaultID);
  }

  // ---- what this person does ---------------------------------------------------

  /** A card is over a column; null: let go without a move (Esc). */
  dragging(d: Dragging | null): void {
    if (this.doneTimer) clearTimeout(this.doneTimer);
    this.doneTimer = null;
    this.drag = d;
    this.publish();
  }

  /** Dropped. The ghost stays with the others until the move reaches them, and
   *  goes at once when there was none, or it failed. */
  dropped(d: Dragging, move: Promise<boolean> | undefined): void {
    if (!move) return this.dragging(null);
    this.dragging(d);
    this.drag = { ...d, done: true };
    this.publish();
    const mine = this.drag;
    const end = () => this.drag === mine && this.dragging(null);
    this.doneTimer = setTimeout(end, DONE_MS);
    void move.then((ok) => ok || end(), end);
  }

  private refOf(path: string): string | null {
    const id = this.src.noteIdOf(path);
    if (!id) return null;
    const known = this.refs.get(id);
    if (known) return known;
    if (!this.asked.has(id)) {
      this.asked.add(id);
      void issueRef(this.src.vaultID, id).then((r) => {
        if (!r) return;
        this.refs.set(id, r);
        this.rev++;
      });
    }
    return null;
  }

  /** The ref of an issue the whole room may know of. The paths of a list kept
   *  from an earlier visit may be from before a folder was renamed. */
  private named(path: string): string | null {
    const { vaultID } = this.src;
    if (vaultID === notes.vaultID && notes.stale) return null;
    return openToRoom(vaultID, this.src.notePath, path) ? this.refOf(path) : null;
  }

  private at(): ProjectAt {
    const at: ProjectAt = { v: 'project', view: VIEW[this.src.view()] };
    const d = this.drag;
    const on = this.src.issue();
    const path = d?.path ?? on?.path;
    const ref = path ? this.named(path) : null;
    if (!ref) return at;
    at.issue = ref;
    if (on?.edit && path === on.path) at.edit = true;
    if (!d) return at;
    // A neighbour that may not be named: the next one that may.
    const col = this.src.columns().get(d.col);
    if (!col) return at;
    let before: string | null = null;
    for (let i = d.before ? col.indexOf(d.before) : -1; i >= 0 && i < col.length && !before; i++) if (col[i] !== d.path) before = this.named(col[i]!);
    at.drag = { issue: ref, col: d.col, ...(before ? { before } : {}), ...(d.done ? { done: true } : {}) };
    return at;
  }

  private publish(): void {
    void this.rev;
    const aw = this.awareness;
    const at = this.at();
    if (!aw) return;
    // An issue that may not be named any more goes now, not with the next turn.
    if (this.said && !at.issue) publishAt(aw, null, this);
    this.said = !!at.issue;
    publishAt(aw, at, this);
  }

  // ---- what the others do --------------------------------------------------------

  private find(ref: string): string | null {
    const rows = this.src.rows();
    if (rows !== this.byRefOf) {
      this.byRefOf = rows;
      this.byRef = new Map();
      for (const r of rows) {
        const known = this.refs.get(this.src.noteIdOf(r.path) ?? '');
        if (known) this.byRef.set(known, r.path);
      }
      if (this.byRef.size < rows.length) void this.hashAll(rows);
    }
    return this.byRef.get(ref) ?? null;
  }

  /** The refs of the issues on this screen not known yet, some at a time. */
  private async hashAll(rows: readonly Row[]): Promise<void> {
    const missing = rows.flatMap((r) => {
      const id = this.src.noteIdOf(r.path);
      return id && !this.refs.has(id) ? [{ id, path: r.path }] : [];
    });
    for (let i = 0; i < missing.length && this.byRefOf === rows; i += 200) {
      const part = missing.slice(i, i + 200);
      const got = await Promise.all(part.map((x) => issueRef(this.src.vaultID, x.id)));
      got.forEach((ref, k) => {
        if (!ref) return;
        this.refs.set(part[k]!.id, ref);
        if (this.byRefOf === rows) this.byRef.set(ref, part[k]!.path);
      });
      this.board?.refresh();
    }
  }

  /** What a person says is only looked up, never put in a selector. */
  private column(ref: string): HTMLElement | null {
    for (const id of this.src.columns().keys()) if (id === ref) return this.src.root().querySelector<HTMLElement>(`[data-stage="${CSS.escape(id)}"] .fb-cards`);
    return null;
  }

  private item(path: string): PeerItem | null {
    const row = this.src.rows().find((r) => r.path === path);
    if (!row) return null;
    const root = this.src.root();
    const q = CSS.escape(path);
    let col: string | null = null;
    let next: string | null = null;
    for (const [id, paths] of this.src.columns()) {
      const i = paths.indexOf(path);
      if (i < 0) continue;
      col = id;
      const nid = paths[i + 1] ? this.src.noteIdOf(paths[i + 1]!) : undefined;
      next = nid ? (this.refs.get(nid) ?? null) : null;
    }
    return { title: row.key ? `${row.key} ${row.title}` : row.title, col, next, el: root.querySelector<HTMLElement>(`[data-path="${q}"]`) };
  }

  destroy(): void {
    for (const s of this.stops) s();
    if (this.doneTimer) clearTimeout(this.doneTimer);
    if (this.rulesTimer) clearTimeout(this.rulesTimer);
  }
}
