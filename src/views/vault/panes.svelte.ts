// Panes: splits of notes (SPEC-PARTE2 §3).
//
// The note area is a tree of panes (lib/pane-tree.ts). `state` is null
// while there is a single pane (the classic reader/editor). The
// *primary* leaf renders the open note (notes.selected + the editing
// controller's session); every other leaf is a NotePane with its own
// note, reader and editor. Live sessions are shared through editorPool,
// so two panes on one note edit one Y.Doc. A pane renders the note view
// its kind picks (lib/note-views.ts): markdown, kanban, canvas.

import { tick, untrack } from 'svelte';
import { vaults } from '../../lib/vaults.svelte.ts';
import { notes } from '../../lib/notes.svelte.ts';
import { books } from '../../lib/books.svelte.ts';
import { uiState } from '../../lib/uistate.svelte.ts';
import { foreignNotes } from '../../lib/foreign-notes.svelte.ts';
import { remoteActivity } from '../../lib/remote-activity.svelte.ts';
import { editorSettings } from '../../lib/editor-settings.svelte.ts';
import { panel } from '../../lib/panel.svelte.ts';
import { layoutStore } from '../../lib/nav/window.ts';
import { linkCandidates } from '../../lib/links.ts';
import { withViewTransition, animate, SPRING, motionAllowed, springIn, exitGhost } from '../../lib/motion.ts';
import { dropZone, noteIdOfKey, NOTE_DRAG_TYPE, type ZoneTarget } from '../../lib/pane-drop.ts';
import { endLinkDrag, isLumiDrag, liveLinkDrag, readLinkDrag, writeLinkDrag, LINK_MIME } from '../../lib/link-drag.ts';
import { classifyLink } from '../../lib/link-open.ts';
import { hoverLinkEl } from './hover.svelte.ts';
import { paneLayout, paneTarget, panesOf, type PaneId, type PaneDir, type WinCmd } from '../../lib/pane-nav.ts';
import {
  single, splitPane, closePane, equalize, setNote, setView, setTab, setApp, focus as focusLeafState, resizeSplit, nudgePane,
  neighbor, cycle, leaves, findLeaf, paneCount, parsePaneState, pruneNotes, newPaneId, isForeign,
  type PaneState, type SplitDir, type PaneApp, type PaneLeaf,
} from '../../lib/pane-tree.ts';
import type { LinkAt } from '../../lib/link-open.ts';
import type { Workspace, ScrollBy } from './workspace.svelte.ts';
import tS from '../../lib/i18n/catalog/shell.ts';
import { fmt } from '../../lib/i18n/core.svelte.ts';

/** What the shell calls on a mounted secondary NotePane. */
export type NotePaneHandle = {
  focus(): void;
  scroll(by: ScrollBy): void;
  enterEdit(): Promise<void>;
  exitEdit(): void;
  isEditing(): boolean;
  element(): HTMLElement | null;
  notePath(): string;
};

export type DropAt = { leaf: string; t: ZoneTarget; rect: { left: number; top: number; width: number; height: number } };

export const PANES_KEY = 'lumi.panes.v1:';

/** The saved split layout of a book (only multi-pane layouts are kept),
 *  pruned to the notes that still exist; null when nothing usable.
 *  Cross-book panes (PaneLeaf.vault) stay while `canOpen(vault)` (the
 *  book is still on this device); their notes are checked once that
 *  book's list is in (the live prune). The primary pane is always the
 *  open book's own. */
export function readSavedLayout(raw: string | null, noteIds: Set<string>, canOpen: (vault: string) => boolean = () => false, home: string | null = null): { state: PaneState; primary: string } | null {
  let o: { state?: unknown; primary?: unknown } | null = null;
  try {
    o = JSON.parse(raw ?? 'null');
  } catch {
    o = null;
  }
  const parsed = o ? parsePaneState(o.state) : null;
  if (!parsed) return null;
  const pruned = pruneNotes(parsed, (n, v) => (v && v !== home ? canOpen(v) : noteIds.has(n)));
  if (!pruned || paneCount(pruned) < 2) return null;
  const own = (id: unknown) => {
    const l = typeof id === 'string' ? findLeaf(pruned.root, id) : null;
    return l && !isForeign(l, home) ? l.id : null;
  };
  const prim = own(o?.primary) ?? own(pruned.active) ?? leaves(pruned.root).find((l) => !isForeign(l, home))?.id ?? null;
  if (!prim) return null;
  return { state: pruned, primary: prim };
}

export class PanesController {
  state = $state.raw<PaneState | null>(null);
  primaryLeaf = $state(newPaneId());
  readonly refs: Record<string, NotePaneHandle | null> = $state({});
  info = $state<Record<string, { editing: boolean; title: string }>>({});
  primaryWrapEl = $state<HTMLElement | null>(null);
  /** The leaf filling the note area (tmux zoom); the others stay
   *  mounted, hidden. Never persisted. */
  zoomed = $state<string | null>(null);
  /** Which pane holds keyboard focus (click focuses panes too). */
  focusedPane = $state<PaneId | null>(null);
  narrowView = $state(false);
  splitNarrow = $state(false);
  dropAt = $state<DropAt | null>(null);
  noteDragging = $state(false);
  prevPane: PaneId | null = null;
  private prevLeaf: string | null = null;
  /** Counts the moves a person makes (keys, clicks, splits): a new pane's
   *  late focus is only for one nobody has left. */
  private moves = 0;

  readonly multi = $derived.by(() => !!this.state && paneCount(this.state) > 1 && this.ws.pane === 'note');
  readonly activeLeafId = $derived(this.state?.active ?? this.primaryLeaf);
  readonly activeIsSecondary = $derived(this.multi && this.activeLeafId !== this.primaryLeaf);
  readonly leafList = $derived(this.state ? leaves(this.state.root) : []);
  readonly layout = $derived.by(() =>
    paneLayout({
      splitNarrow: this.splitNarrow,
      editing: this.ws.edit.mode && !!this.ws.edit.session,
      split: this.ws.edit.mode && editorSettings.value.editMode === 'source' && editorSettings.value.previewSplit && !!this.ws.edit.session?.editable,
      mainHasNote: this.ws.pane === 'note' && !!notes.selectedID && !!notes.content,
    }),
  );
  /** The focused pane when it is on screen; else the pane the current
   *  mode implies. */
  readonly activePane: PaneId = $derived.by(() => {
    if (this.focusedPane === 'leaf' && this.activeIsSecondary) return 'leaf';
    if (this.focusedPane && panesOf(this.layout).includes(this.focusedPane)) return this.focusedPane;
    if (this.ws.edit.mode && this.ws.edit.session) return 'editor';
    return 'main';
  });
  readonly multiPane = $derived(this.multi || this.layout.order.length + (this.layout.stack ? 1 : 0) > 1);

  constructor(private readonly ws: Workspace) {}

  install(): void {
    $effect(() => {
      if (this.zoomed && (!this.multi || !this.state || !findLeaf(this.state.root, this.zoomed))) untrack(() => (this.zoomed = null));
    });

    // The primary leaf follows the open note.
    $effect(() => {
      const id = notes.selectedID;
      untrack(() => {
        if (!this.state) return;
        const l = findLeaf(this.state.root, this.primaryLeaf);
        if (!l) return;
        if (id && l.note !== id) this.state = setNote(this.state, this.primaryLeaf, id);
        else if (!id && !notes.loadingContent && paneCount(this.state) > 1 && this.ws.pane === 'note') {
          // The primary note is gone (deleted): its pane closes.
          this.closeLeaf(this.primaryLeaf);
        }
      });
    });

    // Notes deleted elsewhere close their panes and leave the history.
    $effect(() => {
      const list = notes.list;
      untrack(() => {
        if (notes.loadingList || notes.stale) return;
        const ids = new Set(list.map((n) => n.id));
        this.ws.noteHistory.prune((n) => ids.has(n));
        if (!this.state) return;
        const pruned = pruneNotes(this.state, (n, v) => (this.isForeignVault(v) ? undefined : ids.has(n)));
        if (pruned === this.state) return;
        if (!pruned || paneCount(pruned) < 2) this.state = null;
        else {
          if (!findLeaf(pruned.root, this.primaryLeaf)) this.promote(pruned.active);
          this.state = pruned;
        }
      });
    });

    // Cross-book panes (§3.1): their books' note lists load while a pane
    // needs them, follow the feed, and their deleted notes (or books no
    // longer on this device) close the pane.
    $effect(() => {
      const vs = this.foreignVaults;
      for (const v of vs) {
        void remoteActivity.tick(v);
        untrack(() => {
          if (!books.bookForVault(v)) return;
          if (foreignNotes.get(v).loaded) void foreignNotes.refresh(v);
          else void foreignNotes.ensure(v);
        });
      }
      untrack(() => foreignNotes.retain(vs));
    });
    $effect(() => {
      const vs = this.foreignVaults;
      const lists = vs.map((v) => [v, foreignNotes.get(v)] as const);
      void books.list;
      untrack(() => {
        if (!this.state || vs.length === 0) return;
        const by = new Map(lists);
        const pruned = pruneNotes(this.state, (n, v) => {
          if (!this.isForeignVault(v)) return undefined;
          if (!books.bookForVault(v!)) return false;
          const l = by.get(v!);
          return l?.loaded && !l.error ? l.list.some((x) => x.id === n) : undefined;
        });
        if (pruned === this.state) return;
        if (!pruned || paneCount(pruned) < 2) {
          if (pruned && findLeaf(pruned.root, this.primaryLeaf)) this.collapsed(this.primaryLeaf, pruned);
          this.state = null;
        } else this.state = pruned;
      });
    });

    // Layout per book, per device (only multi-pane layouts are kept).
    $effect(() => {
      const vid = vaults.selectedID;
      const s = this.state;
      const prim = this.primaryLeaf;
      untrack(() => {
        if (!vid || this.ws.plannedFor !== vid || books.isGone(vid)) return;
        try {
          if (s && paneCount(s) > 1) layoutStore().setItem(PANES_KEY + vid, JSON.stringify({ v: 1, state: s, primary: prim }));
          else layoutStore().removeItem(PANES_KEY + vid);
        } catch {
          /* storage unavailable */
        }
      });
    });
  }

  /** The book's saved split layout (pruned to existing notes), or null. */
  savedLayout(vid: string): { state: PaneState; primary: string } | null {
    let raw: string | null = null;
    try {
      raw = layoutStore().getItem(PANES_KEY + vid);
    } catch {
      raw = null;
    }
    return readSavedLayout(raw, new Set(notes.list.map((n) => n.id)), (v) => !!books.bookForVault(v), vid);
  }

  /** The books of the cross-book panes on screen (sorted, unique). */
  readonly foreignVaults = $derived.by(() => {
    const home = vaults.selectedID;
    const out = new Set<string>();
    for (const l of this.leafList) if (isForeign(l, home)) out.add(l.vault!);
    return [...out].sort();
  });

  /** `v` is a vault other than the open book's. */
  isForeignVault(v: string | null | undefined): boolean {
    return !!v && v !== vaults.selectedID;
  }

  /** The vault of the note in leaf `id` (the open book unless it is a
   *  cross-book pane). */
  leafVault(id: string = this.activeLeafId): string | null {
    const l = this.state ? findLeaf(this.state.root, id) : null;
    return l?.vault ?? vaults.selectedID;
  }

  /** A cross-book pane cannot become the primary one (the primary shows
   *  the open book's note): the note's own book opens instead, as Enter
   *  / O would (SPEC-PARTE2 §3.1). */
  private openOwnBook(l: PaneLeaf): void {
    const b = l.vault ? books.bookForVault(l.vault) : null;
    if (!b) return this.ws.flash(tS.toast.bookGone, 'warn');
    uiState.pendingNote = { vault: l.vault!, note: l.note };
    books.setActive(b.id);
  }

  /** A focusin anywhere in the view: track the pane that holds focus. */
  onFocusIn(e: FocusEvent): void {
    const leafEl = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-leaf]') : null;
    if (leafEl?.dataset.leaf && this.state && this.state.active !== leafEl.dataset.leaf) this.state = focusLeafState(this.state, leafEl.dataset.leaf);
    const el = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-pane]') : null;
    const p = (el?.dataset.pane as PaneId | undefined) ?? null;
    if (!p || p === this.focusedPane) return;
    this.prevPane = this.focusedPane;
    this.focusedPane = p;
    this.ws.cmd.resetPreviewKeys();
  }

  /** First click/tap in a pane (lib/pane-click): focus it. */
  activate(leaf: string): void {
    this.moves++;
    if (this.state && this.state.active !== leaf && findLeaf(this.state.root, leaf)) this.state = focusLeafState(this.state, leaf);
    if (leaf !== this.primaryLeaf && this.multi) this.focusedPane = 'leaf';
  }

  /** Mark leaf `id` active in the tree (pointer down, editor focus). */
  markActive(id: string): void {
    if (this.state && this.state.active !== id) this.state = focusLeafState(this.state, id);
  }

  /** Show note `id` in `leaf`; `vault` moves the pane to another book
   *  (null = the open book; undefined = the pane keeps its book). */
  setLeafNote(leaf: string, id: string, vault?: string | null): void {
    if (vault !== undefined && !this.isForeignVault(vault)) vault = null;
    if (this.state) this.state = setNote(this.state, leaf, id, vault);
  }

  setLeafView(leaf: string, view: string | null): void {
    if (this.state) this.state = setView(this.state, leaf, view);
  }

  /** The note view's tab of leaf `leaf` (the primary keeps it in the
   *  workspace while there is one pane). */
  setLeafTab(leaf: string, tab: string | null): void {
    if (this.state && findLeaf(this.state.root, leaf)) this.state = setTab(this.state, leaf, tab);
    if (leaf === this.primaryLeaf) this.ws.soloTab = tab;
  }

  leafTab(leaf: string): string | null {
    if (leaf === this.primaryLeaf && !this.state) return this.ws.soloTab;
    return (this.state ? findLeaf(this.state.root, leaf)?.tab : null) ?? null;
  }

  /** Show an app view (calendar, agenda) in leaf `leaf`; null = its note. */
  setLeafApp(leaf: string, app: PaneApp | null): void {
    if (this.state && findLeaf(this.state.root, leaf)) this.state = setApp(this.state, leaf, app);
    if (leaf === this.primaryLeaf) this.ws.soloApp = app;
  }

  leafApp(leaf: string): PaneApp | null {
    if (leaf === this.primaryLeaf && !this.state) return this.ws.soloApp;
    return (this.state ? findLeaf(this.state.root, leaf)?.app : null) ?? null;
  }

  /** The primary pane is about to show note `id` (openIn): its app view
   *  goes, and its note view opens on `tab`. */
  showNoteInPrimary(id: string, tab: string | null): void {
    this.ws.soloApp = null;
    this.ws.soloTab = tab;
    if (!this.state) return;
    const l = findLeaf(this.state.root, this.primaryLeaf);
    if (!l) return;
    let next = l.note === id ? setApp(this.state, this.primaryLeaf, null) : setNote(this.state, this.primaryLeaf, id);
    next = setTab(next, this.primaryLeaf, tab);
    this.state = next;
  }

  /** Back to one pane: the primary leaf's app / tab move to the workspace. */
  private collapsed(leafId: string, from: PaneState): void {
    const l = findLeaf(from.root, leafId);
    this.ws.soloApp = l?.app ?? null;
    this.ws.soloTab = l?.tab ?? null;
  }

  resize(id: string, i: number, at: number): void {
    if (this.state) this.state = resizeSplit(this.state, id, i, at);
  }

  equalize(): void {
    if (this.state) this.state = equalize(this.state);
  }

  // ---- focus movement (Ctrl-h/j/k/l, Ctrl-w h/j/k/l/w/p) -------------------

  /** Move focus `dir`; false when no pane lies that way. With several
   *  note panes, h/j/k/l follow the pane tree's geometry; the editor |
   *  preview pair of the primary pane moves inside first. */
  navigate = (dir: PaneDir): boolean => {
    this.moves++;
    // Moving to another pane unzooms first (tmux).
    if (this.zoomed) void this.setZoom(null, false);
    if (this.multi && this.state) return this.navigateTree(dir);
    const from = this.activePane;
    const to = paneTarget(this.layout, from, dir, this.prevPane);
    if (!to || to === from) return false;
    void this.focusPaneEl(to, from);
    return true;
  };

  private navigateTree(dir: PaneDir): boolean {
    const t = this.state!;
    const cur = this.activeLeafId;
    if (dir === 'w' || dir === 'p') {
      const to = dir === 'w' ? cycle(t, cur, 1) : (this.prevLeaf && findLeaf(t.root, this.prevLeaf) ? this.prevLeaf : null);
      if (!to || to === cur) return false;
      this.prevLeaf = cur;
      this.focusLeaf(to);
      return true;
    }
    // Inside the primary pane: editor ⇄ split preview first.
    if (!this.activeIsSecondary && this.ws.edit.mode && this.ws.edit.session && (dir === 'h' || dir === 'l')) {
      const inner = this.activePane;
      if (dir === 'l' && inner === 'editor' && this.layout.order.includes('split')) return void this.focusPaneEl('split', 'editor'), true;
      if (dir === 'h' && inner === 'split') return void this.focusPaneEl('editor', 'split'), true;
    }
    const to = neighbor(t, cur, dir);
    if (!to) return false;
    this.prevLeaf = cur;
    this.focusLeaf(to, dir);
    return true;
  }

  async focusPaneEl(to: PaneId, from: PaneId | null = this.activePane): Promise<void> {
    const ed = this.ws.edit;
    switch (to) {
      case 'main':
        this.ws.focusReader();
        return;
      case 'split':
        await ed.splitRef?.focusPreview();
        return;
      case 'editor': {
        ed.splitRef?.revealSource();
        await tick();
        if (from === 'split' && editorSettings.value.previewCursorSync) {
          const line = ed.splitRef?.topLine();
          if (line != null) ed.editorRef?.gotoLine(line);
        }
        ed.editorRef?.focus();
        return;
      }
    }
  }

  focusLeaf(id: string, from?: PaneDir): void {
    if (this.state) this.state = focusLeafState(this.state, id);
    if (id === this.primaryLeaf || !this.multi) {
      const ed = this.ws.edit;
      if (ed.mode && ed.session) {
        const split = editorSettings.value.editMode === 'source' && editorSettings.value.previewSplit && !this.splitNarrow;
        void this.focusPaneEl(from === 'h' && split ? 'split' : 'editor');
      } else void this.focusPaneEl('main');
      return;
    }
    this.refs[id]?.focus();
  }

  // ---- tree edits -----------------------------------------------------------

  private ensureTree(): PaneState | null {
    if (this.state) return this.state;
    const id = notes.selectedID;
    if (!id) return null;
    let s = single(id, this.primaryLeaf);
    if (this.ws.soloTab) s = setTab(s, this.primaryLeaf, this.ws.soloTab);
    if (this.ws.soloApp) s = setApp(s, this.primaryLeaf, this.ws.soloApp);
    this.state = s;
    return this.state;
  }

  leafElement(id: string): HTMLElement | null {
    return this.ws.rootEl?.querySelector<HTMLElement>(`[data-leaf="${id}"]`) ?? null;
  }

  private leafEls(): HTMLElement[] {
    return [...(this.ws.rootEl?.querySelectorAll<HTMLElement>('[data-leaf]') ?? [])];
  }

  /** Zoom `id` (or unzoom with null). The zoomed pane is revealed from
   *  its old box to the full note area (clip, no text distortion); on
   *  unzoom the hidden panes settle back in around it. */
  async setZoom(id: string | null, animated = true): Promise<void> {
    if (id === this.zoomed) return;
    if (id && (!this.multi || !this.state || !findLeaf(this.state.root, id))) {
      this.ws.flash(tS.toast.zoomNeedsSplit, 'warn');
      return;
    }
    const target = id ?? this.zoomed!;
    const el = this.leafElement(target);
    const first = el?.getBoundingClientRect() ?? null;
    // Zoom in: the other panes RECEDE (a snapshot of each shrinks and
    // fades where it stood) while the zoomed one expands over them.
    if (id && animated) {
      for (const x of this.leafEls()) {
        if (x.dataset.leaf !== target) exitGhost(x, { scale: 0.9, opacity: 0 }, { spring: 'gentle', origin: '50% 50%' });
      }
    }
    if (id && this.state) this.state = focusLeafState(this.state, id);
    this.zoomed = id;
    await tick();
    if (!animated || !motionAllowed()) return;
    const now = this.leafElement(target);
    if (id && now && first) {
      // Grow: the pane's content starts where it was (translated to the
      // old box) and slides home while its visible window (clip) widens
      // to the full area — a shared-element grow without scaling text.
      const last = now.getBoundingClientRect();
      const dx = first.left - last.left;
      const dy = first.top - last.top;
      const inset = `inset(0px ${Math.max(0, last.width - first.width)}px ${Math.max(0, last.height - first.height)}px 0px round 12px)`;
      animate(now, [
        { transform: `translate(${dx}px, ${dy}px)`, clipPath: inset },
        { transform: 'none', clipPath: 'inset(0px 0px 0px 0px round 0px)' },
      ], SPRING.glide.ms, SPRING.glide.easing);
    } else if (!id) {
      const others = this.leafEls().filter((x) => x.dataset.leaf !== target);
      // Unzoom: the zoomed pane springs back into its slot (FLIP from
      // the full area) and the others come forward again, one by one.
      others.forEach((x, i) => springIn(x, { scale: 0.9, opacity: 0 }, { spring: 'glide', delay: Math.min(160, 40 + i * 45), origin: '50% 50%' }));
      if (now && first) {
        const last = now.getBoundingClientRect();
        springIn(now, { x: first.left - last.left, y: first.top - last.top, sx: first.width / last.width, sy: first.height / last.height }, { spring: 'glide', origin: '0 0', absolute: true });
      }
    }
  }

  toggleZoom = (id: string = this.activeLeafId): void => {
    void this.setZoom(this.zoomed ? null : id);
  };

  /** Open `note` in a new pane beside (`row`) or below (`col`) leaf `at`.
   *  `vault`: a note of another book (a cross-book pane, §3.1); without
   *  a note, the new pane repeats leaf `at` (and its book). */
  async splitWith(dir: SplitDir, note: string | null, at: string = this.activeLeafId, before = false, vault: string | null = null): Promise<void> {
    // Opening a split unzooms first.
    if (this.zoomed) this.zoomed = null;
    // From the home, the first note simply opens.
    if (this.ws.pane === 'home' || !notes.selectedID) {
      // Nothing to sit beside: another book's note opens in its book.
      if (note && this.isForeignVault(vault)) return this.openOwnBook({ kind: 'leaf', id: '', note, vault });
      if (note) this.ws.openNote(note);
      else this.ws.flash(tS.toast.openNoteFirst, 'warn');
      return;
    }
    const base = this.ensureTree();
    if (!base) return this.ws.flash(tS.toast.openNoteFirst, 'warn');
    const from = findLeaf(base.root, at);
    const target = note ?? from?.note ?? notes.selectedID;
    if (!target) return;
    const v = note ? vault : (from?.vault ?? null);
    const next = splitPane(base, from ? at : base.active, dir, target, undefined, before, this.isForeignVault(v) ? v : null);
    if (!next) return this.ws.flash(tS.toast.tooManyPanes, 'warn');
    // FLIP: remember where every existing pane was.
    const firsts = new Map<string, DOMRect>();
    for (const x of this.leafEls()) firsts.set(x.dataset.leaf!, x.getBoundingClientRect());
    this.state = next;
    const mine = ++this.moves;
    await tick();
    const el = this.leafElement(next.active);
    // The new pane UNFOLDS from the divider it shares with its sibling
    // (scale from that edge, glide: it overshoots a hair and settles)…
    const edge = dir === 'row' ? (before ? 'right center' : 'left center') : before ? 'center bottom' : 'center top';
    springIn(el, dir === 'row' ? { sx: 0.4, opacity: 0 } : { sy: 0.4, opacity: 0 }, { spring: 'glide', origin: edge });
    // …and the neighbours spring to their new sizes.
    for (const x of this.leafEls()) {
      const f = firsts.get(x.dataset.leaf!);
      if (!f || x === el) continue;
      const l = x.getBoundingClientRect();
      if (!l.width || !l.height) continue;
      springIn(x, { x: f.left - l.left, y: f.top - l.top, sx: f.width / l.width, sy: f.height / l.height }, { spring: 'glide', origin: '0 0', absolute: true });
    }
    this.focusedPane = 'leaf';
    this.refs[next.active]?.focus();
    requestAnimationFrame(() => {
      if (this.state?.active === next.active) this.refs[next.active]?.focus();
    });
    // The other panes re-mount inside the split (a board / canvas takes
    // focus when it mounts, after its lazy chunk): the new pane keeps it.
    setTimeout(() => {
      if (this.moves !== mine) return;
      const el = this.leafElement(next.active);
      if (this.state?.active !== next.active && this.state && findLeaf(this.state.root, next.active)) this.state = focusLeafState(this.state, next.active);
      if (el && !el.contains(document.activeElement)) this.refs[next.active]?.focus();
    }, 450);
  }

  /** Make leaf `id` the primary one (it shows notes.selected). A
   *  cross-book leaf never becomes primary. */
  promote(id: string): void {
    if (!this.state || id === this.primaryLeaf) return;
    const l = findLeaf(this.state.root, id);
    if (!l || isForeign(l, vaults.selectedID)) return;
    const wasEditing = this.refs[id]?.isEditing() ?? false;
    if (this.ws.edit.session) this.ws.edit.exit();
    this.primaryLeaf = id;
    void notes.select(l.note).then(() => {
      // The secondary pane released its session with a grace period:
      // the primary picks the same live doc up.
      if (wasEditing) void this.ws.edit.enter();
    });
  }

  closeLeaf = (id: string = this.activeLeafId): void => {
    if (!this.state || paneCount(this.state) < 2) {
      if (this.ws.edit.mode) this.ws.edit.exitAnimated();
      else this.ws.closeNote();
      return;
    }
    const next = closePane(this.state, id);
    if (!next) return;
    const home = vaults.selectedID;
    if (id === this.primaryLeaf) {
      // The primary goes: its heir is the nearest pane of this book. Only
      // cross-book panes left: the book of the focused one opens.
      const own = leaves(next.root).filter((l) => !isForeign(l, home));
      if (own.length === 0) return this.openOwnBook(findLeaf(next.root, next.active) ?? leaves(next.root)[0]);
    }
    void withViewTransition(async () => {
      if (id === this.primaryLeaf) {
        const act = findLeaf(next.root, next.active);
        this.promote(act && !isForeign(act, home) ? act.id : leaves(next.root).find((l) => !isForeign(l, home))!.id);
      }
      this.state = paneCount(next) > 1 ? next : null;
      if (!this.state) {
        this.primaryLeaf = leaves(next.root)[0].id;
        this.collapsed(this.primaryLeaf, next);
      }
      delete this.refs[id];
      await tick();
      // Focus once the new tree is on screen. A view transition runs this
      // update a frame later: focusing on the next microtask (as before)
      // aimed at the old tree — a pane about to unmount — and the
      // keyboard fell to <body>.
      this.focusLeaf(next.active);
    });
  };

  onlyLeaf(id: string = this.activeLeafId): void {
    if (!this.state) return;
    const l = findLeaf(this.state.root, id);
    // `Ctrl-w o` on a cross-book pane: that note alone means its book.
    if (l && isForeign(l, vaults.selectedID)) return this.openOwnBook(l);
    if (id !== this.primaryLeaf) this.promote(id);
    const from = this.state;
    void withViewTransition(async () => {
      this.collapsed(id, from);
      this.state = null;
      await tick();
      this.focusLeaf(this.primaryLeaf);
    });
  }

  setPrimaryView(view: string | null): void {
    const base = this.ensureTree();
    if (base) this.state = setView(base, this.primaryLeaf, view);
  }

  /** Window commands: Ctrl-w v/s/q/o/=/f/F/</>/+/- and :vsplit etc. */
  runWin = (cmd: WinCmd, o: { link?: LinkAt | null; arg?: string } = {}): void => {
    switch (cmd) {
      case 'vsplit':
      case 'split': {
        let note: string | null = null;
        // `:vsplit name` from a cross-book pane looks in that pane's book.
        const v = this.leafVault();
        if (o.arg) {
          const hit = linkCandidates(foreignNotes.list(v), o.arg, { limit: 1 })[0];
          if (!hit) return this.ws.flash(fmt(tS.toast.noNoteMatches, { arg: o.arg }), 'warn');
          note = hit.id;
        }
        void this.splitWith(cmd === 'vsplit' ? 'row' : 'col', note, this.activeLeafId, false, v);
        return;
      }
      case 'newWindow': this.ws.newWindow(); return;
      case 'noteWindow': this.ws.openNoteWindow(); return;
      case 'panel': panel.toggle(); return;
      case 'dockRight': panel.setDock('right'); return;
      case 'dockLeft': panel.setDock('left'); return;
      case 'close': this.closeLeaf(); return;
      case 'only': this.onlyLeaf(); return;
      case 'zoom': this.toggleZoom(); return;
      case 'equal': this.equalize(); return;
      case 'linkV':
      case 'linkH': {
        const l = o.link ?? this.ws.readerLinkTarget();
        if (!l) return this.ws.flash(tS.toast.noLinkUnderCursor, 'warn');
        this.ws.followLink(l.href, cmd === 'linkV' ? 'vsplit' : 'hsplit', this.ws.leafPath(), l.wiki);
        return;
      }
      case 'wider':
      case 'narrower':
      case 'taller':
      case 'shorter':
        if (!this.state) return;
        this.state = nudgePane(this.state, this.activeLeafId, cmd === 'wider' || cmd === 'narrower' ? 'row' : 'col', cmd === 'wider' || cmd === 'taller' ? 0.05 : -0.05);
        return;
    }
  };

  // ---- drag a note (explorer row) or a lumi link onto a pane (SPEC-NAVEGACAO §5.6)
  // Edges open a split on that side, the centre opens the note in that
  // pane (not on the pane the drag started in: that is no navigation).

  private dropTargetAt(x: number, y: number): DropAt | null {
    const stage = this.ws.previewEl;
    if (!stage || this.ws.pane !== 'note') return null;
    const els = this.multi ? [...stage.querySelectorAll<HTMLElement>('[data-leaf]')] : [stage];
    const from = liveLinkDrag()?.leaf ?? null;
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      const leaf = el.dataset.leaf ?? this.primaryLeaf;
      const t = dropZone(r, x, y, { center: leaf !== from });
      if (t) return { leaf, t, rect: { left: r.left, top: r.top, width: r.width, height: r.height } };
    }
    return null;
  }

  onStageDragOver = (e: DragEvent): void => {
    // An inner target took it (a board lane, the editor's text).
    if (e.defaultPrevented) {
      this.dropAt = null;
      return;
    }
    if (!e.dataTransfer || !isLumiDrag(e.dataTransfer.types)) return;
    const d = this.dropTargetAt(e.clientX, e.clientY);
    this.dropAt = d;
    if (d) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  onStageDrop = (e: DragEvent): void => {
    if (e.defaultPrevented) return;
    const d = this.dropAt ?? this.dropTargetAt(e.clientX, e.clientY);
    this.dropAt = null;
    const link = readLinkDrag(e.dataTransfer);
    const key = link ? null : e.dataTransfer?.getData(NOTE_DRAG_TYPE);
    const id = link ? (link.note ?? this.ws.notesFor(link.vault).find((n) => n.path === link.path)?.id ?? null) : key ? noteIdOfKey(key) : null;
    if (!d || !id) return;
    e.preventDefault();
    this.ws.explorer.fx = null;
    this.noteDragging = false;
    endLinkDrag();
    const vault = link?.vault ?? vaults.selectedID;
    const foreign = this.isForeignVault(vault);
    if (foreign && vault && !books.bookForVault(vault)) return this.ws.flash(tS.toast.bookGone, 'warn');
    if (d.t.side === 'center' || !d.t.dir) return this.ws.openIn(id, 'current', d.leaf, { vault });
    void this.splitWith(d.t.dir, id, d.leaf, d.t.before, foreign ? vault : null);
  };

  /** A note link dragged from rendered text (reader, Live, a board card,
   *  the panel): carries the lumi link (+ the deep link for outside the
   *  window). External links keep the browser default. */
  onLinkDragStart = (e: DragEvent): void => {
    const dt = e.dataTransfer;
    if (!dt || Array.from(dt.types).includes(LINK_MIME)) return;
    const el = hoverLinkEl(e.target);
    if (!el) return;
    const wl = el.getAttribute('data-wiki-link');
    const href = wl ?? el.getAttribute('data-lp-note') ?? el.getAttribute('href') ?? '';
    if (!href || (wl == null && href.startsWith('#'))) return;
    const leaf = el.closest<HTMLElement>('[data-leaf]')?.dataset.leaf ?? this.primaryLeaf;
    const vault = this.leafVault(leaf);
    const fromPath = el.closest<HTMLElement>('[data-note-path]')?.dataset.notePath ?? this.ws.leafPath(leaf);
    const t = classifyLink(this.ws.notesFor(vault), fromPath, href, wl != null);
    if (t.kind !== 'note' || !vault) return;
    // The editor wrote its own text payload: a link drag replaces it.
    if (el.closest('.cm-editor')) dt.clearData();
    writeLinkDrag(dt, { vault, path: t.note.path, note: t.note.id }, leaf);
    dt.effectAllowed = 'copyLink';
    this.ws.hover.close();
  };

  onLinkDragEnd = (): void => {
    endLinkDrag();
    this.dropAt = null;
  };
}
