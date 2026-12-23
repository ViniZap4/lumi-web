// Pane-local back/forward history (SPEC-NAVEGACAO §1). Each pane owns a
// NavHistory (lib/nav/history.ts); this controller records what a pane
// shows (note, book, view tab, app view), restores an entry into that
// pane only, and reports the edges. Memory + sessionStorage per tab
// (LGPD: a history is a reading log, never on disk or synced).

import { untrack } from 'svelte';
import { books } from '../../lib/books.svelte.ts';
import { vaults } from '../../lib/vaults.svelte.ts';
import { notes } from '../../lib/notes.svelte.ts';
import { foreignNotes } from '../../lib/foreign-notes.svelte.ts';
import { isEditableTarget } from '../../lib/shortcuts.ts';
import { kinds } from '../../lib/kind-index.svelte.ts';
import { NavHistory, type NavEntry } from '../../lib/nav/history.ts';
import { NavKeymap } from '../../lib/nav/nav-keys.ts';
import { navGuard } from '../../lib/nav/guard.ts';
import { ListedBooks, NAV_KEY, pruneStored, type GoneBooks } from '../../lib/nav/listed.ts';
import { appNav } from '../../lib/nav/app-nav.svelte.ts';
import { uiState } from '../../lib/uistate.svelte.ts';
import { modeOf, modeStep, scrollFraction, scrollTopFor } from '../../lib/nav/restore.ts';
import { editorSettings } from '../../lib/editor-settings.svelte.ts';
import { findLeaf, type PaneApp } from '../../lib/pane-tree.ts';
import tn from '../../lib/i18n/catalog/nav.ts';
import { projectPane, type ProjectPaneState } from '../../lib/projects2/nav/pane-state.ts';
import { navKey, setProjectState } from '../../lib/projects2/nav/history.ts';
import { lastModel } from '../../lib/projects2/p2book.ts';
import type { Workspace } from './workspace.svelte.ts';

/** The history entry's kind icon and tone (SPEC-CORES-TIPOS §6). */
function kindData(vault: string, n: { path: string; kind?: string } | null | undefined): { icon: string; tone?: string; dash?: boolean } {
  if (!n) return { icon: 'note' };
  const k = kinds.noteStyle(vault, n);
  return { icon: k.icon, tone: k.tone, ...(k.unregistered ? { dash: true } : {}) };
}

export interface NavData {
  /** The note's book (the open book's id for an own note). */
  vault: string;
  note: string;
  tab: string | null;
  app: PaneApp | null;
  /** The target's type icon (lib/icons.ts), for the history list. */
  icon?: string;
  /** Its kind tone (SPEC-CORES-TIPOS §6) and unregistered issue type. */
  tone?: string;
  dash?: boolean;
}
export type NavItem = NavEntry<NavData>;

const SETTLE_MS = 90;
const NOTICE_MS = 1200;

export class NavController {
  private hist = new Map<string, NavHistory<NavData>>();
  private restoring = new Map<string, { key: string; at: number }>();
  /** Panes on their way to a note just opened: a view transition swaps the
   *  page a moment later. `from`: the entry they still show until then. */
  private going = new Map<string, { from: string | null; to: NavItem }>();
  private seeded = false;
  private readonly listed = new ListedBooks();
  private lastActive: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  /** Bumped on every change so buttons / lists re-read the histories. */
  version = $state(0);
  /** "início do histórico" / "fim do histórico" for the margin line. */
  notice = $state<string | null>(null);

  constructor(private readonly ws: Workspace) {}

  private dispose: (() => void) | null = null;
  private offInput: (() => void) | null = null;
  private readonly keys = new NavKeymap();

  /** Starts recording. Lazy (the shell chunk stays small): runs from an
   *  effect root, not a component. */
  install(): void {
    if (this.dispose) return;
    this.dispose = $effect.root(() => this.watch());
    this.offInput = this.listen();
    projectPane.connect((el, note, s) => this.projectState(el, note, s));
  }

  /** A project view's filter, grouping or cursor changed: the entry it
   *  shows takes it (SPEC-NAVEGACAO-PROJETOS §5: an update, never a push). */
  private projectState(el: Element, note: string, s: ProjectPaneState): void {
    const id = el.closest<HTMLElement>('[data-leaf]')?.dataset.leaf ?? this.ws.panes.primaryLeaf;
    const h = this.hist.get(id);
    if (h && setProjectState(h, note, s)) this.save(id, h);
  }

  destroy(): void {
    this.dispose?.();
    this.dispose = null;
    this.offInput?.();
    this.offInput = null;
    projectPane.connect(null);
    if (this.timer) clearTimeout(this.timer);
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
  }

  private watch(): void {
    // Sign-out, vault.revoked, a book off the list: nothing of it stays.
    $effect(() => {
      const gone = this.listed.update();
      if (gone) untrack(() => this.prune(gone));
    });
    $effect(() => {
      const pn = this.ws.panes;
      void pn.leafList;
      void pn.state?.active;
      void vaults.selectedID;
      void notes.selectedID;
      void this.ws.pane;
      void this.ws.soloApp;
      void this.ws.soloTab;
      void pn.info;
      void this.ws.edit.mode;
      untrack(() => this.schedule());
    });
  }

  // ---- input --------------------------------------------------------------

  /** The pane under a pointer event (else the focused one). */
  private leafAt(e: Event): string {
    const el = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-leaf]') : null;
    return el?.dataset.leaf ?? this.ws.panes.activeLeafId;
  }

  private listen(): () => void {
    const ws = this.ws;
    // Modified keys only (chords with Space / Ctrl-w stay with the
    // palette leader and the pane keys): Ctrl-o / Ctrl-i, ⌘[ ⌘], Alt-←/→,
    // Ctrl-Shift-h. The editor owns Ctrl-o / Ctrl-i (vim's jumplist first).
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey || e.altKey)) return;
      if (e.key === 'w' || e.key === 'W') return;
      // The settings screen over the book has its own context (lib/nav/app-nav).
      if (ws.cmd.overlayOpen() || document.querySelector('[data-testid="settings-view"]')) return;
      const t = e.target as HTMLElement | null;
      const inCM = !!t?.closest?.('.cm-editor');
      const hintKey = e.ctrlKey && e.shiftKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'h';
      if (!hintKey) {
        if (!inCM && isEditableTarget(t)) return;
        // Typing in the editor: Alt-arrows are word motion there.
        if (inCM && (!ws.cmd.eff.vim || ws.edit.vimState.mode === 'insert' || ws.edit.vimState.mode === 'replace')) return;
      }
      const r = this.keys.feed(e, inCM ? 'editor.normal' : 'reader', { jumps: true });
      this.keys.reset();
      if (!r) return;
      if (r.command === 'nav.back' || r.command === 'nav.forward') {
        e.preventDefault();
        e.stopPropagation();
        this.move(r.command === 'nav.back' ? -1 : 1);
      } else if (r.command === 'hints.start') {
        e.preventDefault();
        e.stopPropagation();
        ws.cmd.openHints();
      }
    };
    // Mouse buttons 4 / 5 (back / forward) over a pane.
    const onMouse = (e: MouseEvent) => {
      if (e.button !== 3 && e.button !== 4) return;
      if (uiState.settings || ws.cmd.overlayOpen()) return;
      e.preventDefault();
      if (e.type === 'mouseup') this.move(e.button === 3 ? -1 : 1, this.leafAt(e));
    };
    // The browser's own Back / Forward (and trackpad swipes) become
    // pane navigation: two guard entries around the current one.
    let guarded = false;
    // On the way back to the middle entry after a move of ours.
    let returning = false;
    const onPop = (e: PopStateEvent) => {
      const g = (e.state as { lumiNav?: number } | null)?.lumiNav;
      if (!guarded) return;
      if (g === 1 && returning) {
        // The shell wrote the new address on the guard entry just left.
        returning = false;
        navGuard.until = performance.now() + 400;
        if (!uiState.settings) ws.writeAddress();
      }
      // Any other entry is a link typed or pasted: App.svelte follows it.
      if (g !== 0 && g !== 2) return;
      const dir = g === 0 ? -1 : 1;
      // Under the settings no pane moves: the app history does, and it asks
      // first about edits not saved.
      if (uiState.settings) appNav().move(dir);
      else this.move(dir);
      returning = true;
      navGuard.until = performance.now() + 400; // after the move, which may be slow
      history.go(g === 0 ? 1 : -1);
    };
    try {
      if ((history.state as { lumiNav?: number } | null)?.lumiNav == null) {
        history.replaceState({ lumiNav: 0 }, '');
        history.pushState({ lumiNav: 1 }, '');
        history.pushState({ lumiNav: 2 }, '');
        history.go(-1);
      }
      guarded = true;
    } catch {
      /* no history API (tests) */
    }
    // Where the reader is, kept on the entry it shows (restored on return).
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const onScroll = (e: Event) => {
      const el = e.target as HTMLElement | null;
      if (!el || !(el instanceof HTMLElement)) return;
      const id = el.closest<HTMLElement>('[data-leaf]')?.dataset.leaf ?? (el === ws.readerEl() ? ws.panes.primaryLeaf : null);
      if (!id || this.scrollerOf(id) !== el) return;
      clearTimeout(timers.get(id));
      timers.set(id, setTimeout(() => this.capture(id), 150));
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mouseup', onMouse, true);
    window.addEventListener('auxclick', onMouse, true);
    window.addEventListener('popstate', onPop);
    return () => {
      for (const t of timers.values()) clearTimeout(t);
      document.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mouseup', onMouse, true);
      window.removeEventListener('auxclick', onMouse, true);
      window.removeEventListener('popstate', onPop);
    };
  }

  // ---- recording ----------------------------------------------------------

  private leafIds(): string[] {
    const pn = this.ws.panes;
    return pn.state ? pn.leafList.map((l) => l.id) : [pn.primaryLeaf];
  }

  /** What leaf `id` shows now, or null while it shows nothing (home). */
  snapshot(id: string): NavItem | null {
    const pn = this.ws.panes;
    const home = vaults.selectedID;
    if (!home) return null;
    let vault = home;
    let note: string | null;
    let tab: string | null;
    let app: PaneApp | null;
    const l = pn.state ? findLeaf(pn.state.root, id) : null;
    if (l) {
      vault = l.vault ?? home;
      note = l.note;
      tab = l.tab ?? null;
      app = l.app ?? null;
    } else if (!pn.state && id === pn.primaryLeaf) {
      if (this.ws.pane !== 'note') return null;
      note = notes.selectedID;
      tab = this.ws.soloTab;
      app = this.ws.soloApp;
    } else return null;
    // Its page may still show for a moment after the book is gone.
    return note && !this.listed.isGone(vault) ? this.item(id, vault, note, tab, app) : null;
  }

  private item(id: string, vault: string, note: string, tab: string | null, app: PaneApp | null): NavItem {
    const own = vault === vaults.selectedID ? notes.list.find((n) => n.id === note) : foreignNotes.get(vault).list.find((n) => n.id === note);
    const title = own?.title || own?.path?.split('/').pop() || note;
    // A v2 project's view is state of its entry, not an address: a view
    // change updates the entry (SPEC-NAVEGACAO-PROJETOS §5, D2).
    return { key: navKey(vault, note, app, tab, !!tab && lastModel(vault) === 2), title, ...(app || tab ? {} : { mode: modeOf(this.isEditing(id), editorSettings.value.editMode) }), data: { vault, note, tab, app, ...(app ? { icon: 'view.calendar' } : kindData(vault, own)) } };
  }

  // ---- mode and scroll of a pane (SPEC-NAVEGACAO §1.2) ---------------------------

  private isEditing(id: string): boolean {
    const pn = this.ws.panes;
    return id === pn.primaryLeaf ? !!this.ws.edit.mode : !!pn.info[id]?.editing;
  }

  /** The reader's scroller of leaf `id`. */
  private scrollerOf(id: string): HTMLElement | null {
    const pn = this.ws.panes;
    if (id === pn.primaryLeaf) return this.ws.readerEl();
    return pn.refs[id]?.element()?.querySelector<HTMLElement>('.pane-scroll') ?? null;
  }

  /** Keep where the reader is (and its mode) on the entry the pane shows. */
  capture(id: string): void {
    const h = this.hist.get(id);
    const snap = this.snapshot(id);
    if (!h?.current || !snap || h.current.key !== snap.key) return;
    if (snap.mode) h.setMode(snap.mode);
    const el = snap.mode === 'reader' ? this.scrollerOf(id) : null;
    if (el) {
      const f = scrollFraction(el.scrollTop, el.scrollHeight, el.clientHeight);
      h.remember(f ?? 0);
    }
    this.save(id, h);
  }

  /** The entry's mode and scroll, once the pane shows its note (the
   *  content lands async: a few frames of patience, never a loop). */
  private restore(id: string, e: NavItem): void {
    const d = e.data;
    if (!d || d.app || d.tab || typeof requestAnimationFrame !== 'function') return;
    let tries = 0;
    let modeDone = !e.mode;
    const step = () => {
      const pn = this.ws.panes;
      const shows = id === pn.primaryLeaf ? notes.selectedID === d.note : !!pn.state && findLeaf(pn.state.root, id)?.note === d.note;
      if (shows && !modeDone) {
        const todo = modeStep(e.mode, this.isEditing(id) || (id === pn.primaryLeaf && this.ws.edit.loading));
        modeDone = true;
        if (todo === 'enter' && (e.mode === 'live' || e.mode === 'source') && editorSettings.value.editMode !== e.mode) editorSettings.update({ editMode: e.mode });
        if (todo === 'enter') void (id === pn.primaryLeaf ? this.ws.edit.enter() : pn.refs[id]?.enterEdit());
        else if (todo === 'exit') {
          if (id === pn.primaryLeaf) this.ws.edit.exit();
          else pn.refs[id]?.exitEdit();
        }
      }
      const reading = !this.isEditing(id);
      const el = shows && reading && e.scroll != null ? this.scrollerOf(id) : null;
      if (el && el.scrollHeight - el.clientHeight > 0) {
        el.scrollTop = scrollTopFor(e.scroll!, el.scrollHeight, el.clientHeight);
        return;
      }
      if (++tries < 60 && (e.scroll != null || !modeDone)) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.settle();
    }, SETTLE_MS);
  }

  /** Pane `id` is about to show another note: what it shows (or was on its
   *  way to) is an entry first, however briefly it was there (§1.1). */
  leaving(id: string, vault: string | null, note: string, tab: string | null = null): void {
    this.settle();
    this.arrive(id);
    // A new navigation: the pane no longer waits for the last H / L.
    this.restoring.delete(id);
    if (vault && !this.listed.isGone(vault)) this.going.set(id, { from: this.snapshot(id)?.key ?? null, to: this.item(id, vault, note, tab, null) });
  }

  /** The note pane `id` is on its way to counts as already there. */
  private arrive(id: string): void {
    const g = this.going.get(id);
    if (!g) return;
    this.going.delete(id);
    let h = this.hist.get(id);
    if (!h) this.hist.set(id, (h = new NavHistory<NavData>()));
    h.push(g.to);
    this.save(id, h);
  }

  /** The first history of the primary pane: what a reload kept, then the
   *  notes opened before this chunk arrived (the shell's own list). */
  private start(id: string, snap: NavItem): NavHistory<NavData> {
    const { back, fwd, current } = this.ws.noteHistory;
    const primary = id === this.ws.panes.primaryLeaf;
    const first = primary && !this.seeded && !!current;
    if (primary) this.seeded = true;
    if (!first) return this.load(id, snap) ?? new NavHistory<NavData>();
    const vault = vaults.selectedID!;
    const seen = [...back, current, ...[...fwd].reverse()].map((n) => (n === snap.data!.note ? snap : this.item(id, vault, n, null, null)));
    const h = this.load(id, seen[0]!) ?? new NavHistory<NavData>();
    for (const e of seen) h.push(e);
    h.index -= fwd.length;
    return h;
  }

  /** Record what every pane shows now (also called before a move so a
   *  navigation made a moment ago is already an entry). */
  settle(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const ids = this.leafIds();
    for (const id of [...this.hist.keys()]) if (!ids.includes(id)) this.forget(id);
    const pn = this.ws.panes;
    const active = pn.activeLeafId;
    for (const id of ids) {
      const snap = this.snapshot(id);
      if (!snap) continue;
      let h = this.hist.get(id);
      if (!h) {
        const src = this.lastActive && this.lastActive !== id ? this.hist.get(this.lastActive) : null;
        h = src ? src.copyForSplit() : this.start(id, snap);
        this.hist.set(id, h);
      }
      const r = this.restoring.get(id);
      if (r) {
        if (r.key === snap.key || Date.now() - r.at > 1500) this.restoring.delete(id);
        else continue;
      }
      // Not there yet: still the page it leaves.
      const g = this.going.get(id);
      if (g && (snap.key === g.from || snap.key === h.current?.key) && snap.data!.note !== g.to.data!.note) continue;
      this.going.delete(id);
      h.push(snap);
      this.save(id, h);
    }
    this.lastActive = active;
    this.version++;
  }

  private storeKey(): string | null {
    return vaults.selectedID ? NAV_KEY + vaults.selectedID : null;
  }

  /** A reload keeps the primary pane's history (session only). */
  private load(id: string, snap: NavItem): NavHistory<NavData> | null {
    const k = this.storeKey();
    if (!k || id !== this.ws.panes.primaryLeaf || this.ws.panes.state) return null;
    try {
      const h = NavHistory.from<NavData>(JSON.parse(sessionStorage.getItem(k) ?? 'null'));
      if (books.complete) h?.prune((e) => !!books.bookForVault(e.data!.vault));
      return h && h.current?.key === snap.key ? h : null;
    } catch {
      return null;
    }
  }

  private save(id: string, h: NavHistory<NavData>): void {
    const k = this.storeKey();
    if (!k || id !== this.ws.panes.primaryLeaf || this.ws.panes.state) return;
    try {
      sessionStorage.setItem(k, JSON.stringify(h));
    } catch {
      /* storage unavailable */
    }
  }

  /** A pane was closed: its history goes with it. */
  forget(id: string): void {
    this.hist.delete(id);
    this.restoring.delete(id);
    this.going.delete(id);
  }

  /** Entries of the books in `gone` leave every pane, then the storage. */
  private prune(gone: GoneBooks): void {
    const alive = (e: NavItem): boolean => !gone.vaults.has(e.data!.vault);
    for (const [id, g] of this.going) if (!alive(g.to)) this.going.delete(id);
    for (const [id, h] of this.hist) {
      h.prune(alive);
      // A move under way ended with its entry, or its key is still there.
      const r = this.restoring.get(id);
      if (r && h.current?.key !== r.key) this.restoring.delete(id);
      this.save(id, h);
    }
    if (vaults.selectedID && gone.vaults.has(vaults.selectedID)) this.ws.noteHistory.reset();
    pruneStored((v) => gone.vaults.has(v));
    this.version++;
  }

  // ---- queries ------------------------------------------------------------

  historyOf(id: string = this.ws.panes.activeLeafId): NavHistory<NavData> | null {
    void this.version;
    return this.hist.get(id) ?? null;
  }
  canBack(id?: string): boolean {
    return !!this.historyOf(id)?.canBack;
  }
  canForward(id?: string): boolean {
    return !!this.historyOf(id)?.canForward;
  }

  /** The pane's entries, newest last, for the long-press list. */
  entriesOf(id?: string): { entries: NavItem[]; index: number } {
    const h = this.historyOf(id);
    return h ? { entries: h.entries, index: h.index } : { entries: [], index: -1 };
  }

  private isStale = (e: NavItem): boolean => {
    const d = e.data;
    if (!d) return false;
    if (d.vault === vaults.selectedID) return !notes.loadingList && !notes.stale && !notes.list.some((n) => n.id === d.note);
    const f = foreignNotes.get(d.vault);
    return f.loaded && !f.error && !f.list.some((n) => n.id === d.note);
  };

  // ---- moving -------------------------------------------------------------

  back = (id?: string): boolean => this.move(-1, id);
  forward = (id?: string): boolean => this.move(1, id);

  move(dir: 1 | -1, id: string = this.ws.panes.activeLeafId): boolean {
    this.settle();
    // Leaving: the entry keeps where the reader is and its mode.
    this.capture(id);
    this.arrive(id);
    const h = this.hist.get(id);
    if (!h) return this.edge(dir < 0 ? 'start' : 'end');
    const r = dir < 0 ? h.back(this.isStale) : h.forward(this.isStale);
    if (r.skipped) this.ws.flash(tn.history.stale, 'warn');
    if (!r.moved) return r.edge ? this.edge(r.edge) : false;
    this.jump(id, h);
    return true;
  }

  /** Go to entry `i` of the pane's list (the long-press menu). */
  goto(i: number, id: string = this.ws.panes.activeLeafId): void {
    this.settle();
    this.capture(id);
    this.arrive(id);
    const h = this.hist.get(id);
    if (!h || i < 0 || i >= h.entries.length || i === h.index) return;
    h.index = i;
    this.jump(id, h);
  }

  private jump(id: string, h: NavHistory<NavData>): void {
    const e = h.current;
    const d = e?.data;
    if (!e || !d) return;
    this.restoring.set(id, { key: e.key, at: Date.now() });
    projectPane.stash(d.note, d.tab && e.cursor ? (e.cursor as ProjectPaneState) : null);
    const ws = this.ws;
    ws.openIn(d.note, 'current', id, { history: false, vault: d.vault, tab: d.tab });
    if (d.vault === vaults.selectedID) ws.panes.setLeafApp(id, d.app);
    this.restore(id, e);
    this.save(id, h);
    this.version++;
  }

  private edge(which: 'start' | 'end'): false {
    this.notice = which === 'start' ? tn.history.start : tn.history.end;
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => (this.notice = null), NOTICE_MS);
    return false;
  }
}
