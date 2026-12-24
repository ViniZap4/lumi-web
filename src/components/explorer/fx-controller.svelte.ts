// The floating explorer's state and behaviour (FloatingExplorer.svelte
// renders it): Miller navigation over the book's notes, prompts, delete
// confirm, filter, context menu, drag-to-folder. It only navigates
// inside the book: `h` at the book root and `gb` open Início (LUMI-144)
// (the dropdown under the top bar's book chip). One keymap
// (lib/shell-keymap) drives it.

import { tick, untrack } from 'svelte';
import { MillerNav } from '../../lib/miller.svelte.ts';
import { goesOn, ShellKeymap, type ShellAction } from '../../lib/shell-keymap.ts';
import { notes } from '../../lib/notes.svelte.ts';
import { toasts } from '../../lib/toasts.svelte.ts';
import { menuFor, type MenuItem } from '../../lib/context-actions.ts';
import { explorerLegend, type LegendItem } from '../../lib/legend.ts';
import { parentDir, type Entry } from '../../lib/notetree.ts';
import type { OpenWhere } from '../../lib/link-open.ts';
import { entrance, flyIn, flyOut, folderTravel } from './fx-motion.ts';
import type { FxOps, FxPrompt, FxInitial } from './fx-types.ts';
import { fmt } from '../../lib/i18n/core.svelte.ts';
import t from '../../lib/i18n/catalog/explorer.ts';
import { adoptHost } from '../../lib/projects2/adopt-host.svelte.ts';

/** What the overlay reads from its props (always the current values). */
export interface FxInputs {
  bookName: string;
  initial: FxInitial;
  ops: FxOps;
  yanked: Entry | null;
  sheet: boolean;
  onopen: (noteID: string, where: OpenWhere, from?: HTMLElement | null) => void;
  ondragnote?: (on: boolean) => void;
  onedit?: (noteID: string) => void;
  onapp?: (a: ShellAction) => void;
  onclose: (dir?: string) => void;
}

type PromptBar = { focus(caretAtStart?: boolean): void; submit(): Promise<void> };
type Menu = { x: number; y: number; items: MenuItem[]; entry: Entry | null; title: string };

export class FxController {
  readonly nav = new MillerNav(() => notes.list);
  private readonly keymap = new ShellKeymap();

  rootEl = $state<HTMLElement | null>(null);
  colEl = $state<HTMLElement | null>(null);
  col = $state<{ pageRows(): number } | null>(null);
  filterOpen = $state(false);
  filterInput = $state<HTMLInputElement | null>(null);
  filterFocused = $state(false);
  prompt = $state<FxPrompt | null>(null);
  promptBar = $state<PromptBar | null>(null);
  pendingDelete = $state<Entry | null>(null);
  busy = $state(false);
  pending = $state<string | null>(null);
  flashMsg = $state<string | null>(null);
  showPreview = $state(true);
  menu = $state<Menu | null>(null);
  hintsOpen = $state(false);
  draggingOut = $state(false);
  /** The folder style picker (SPEC-CORES-TIPOS §7.5): its folder and
   *  where it sits (under the row, in the panel's coordinates). */
  styling = $state<{ path: string; name: string; anchor: { top: number; left: number } | null } | null>(null);
  private flashTimer: ReturnType<typeof setTimeout> | null = null;
  private lastDir: string | null = null;
  private closed = false;

  readonly legendState = $derived.by(() =>
    this.pendingDelete ? 'confirm' : this.prompt ? 'prompt' : this.filterFocused ? 'filter' : 'files',
  );
  readonly legendItems = $derived.by(() => explorerLegend(this.legendState));

  constructor(
    private readonly p: () => FxInputs,
    private readonly setYanked: (e: Entry | null) => void,
    start: { note: string | null; dir: string; showHidden: boolean },
  ) {
    this.nav.showHidden = start.showHidden;
    // Start at the current note's folder, cursor on the note.
    untrack(() => {
      const n = start.note ? notes.list.find((x) => x.id === start.note) : null;
      if (n) this.nav.reveal(n.id);
      else this.nav.goTo(start.dir);
    });
  }

  install(): void {
    // Folder travel (l / h): the columns shift like a camera moving one
    // step deeper or back (fx-motion.folderTravel).
    $effect(() => {
      const d = this.nav.dir;
      const prev = untrack(() => this.lastDir);
      this.lastDir = d;
      if (prev == null || prev === d) return;
      const deeper = d.length > prev.length && d.startsWith(prev);
      void tick().then(() => folderTravel(this.rootEl, this.colEl, deeper));
    });
  }

  /** The overlay mounted: focus, fly in, ripple the rows, run `initial`. */
  mounted(): void {
    void tick().then(() => {
      if (this.closed) return; // in the same tick it opened
      this.focusCurrent();
      this.flyIn();
      this.entrance();
      this.runInitial();
    });
  }

  destroy(): void {
    this.closed = true;
    if (this.flashTimer) clearTimeout(this.flashTimer);
  }

  // ---- motion ---------------------------------------------------------------

  private flyIn(): void {
    flyIn(this.rootEl, this.p().sheet);
  }

  private entrance(): void {
    entrance(this.colEl);
  }

  // ---- basics ---------------------------------------------------------------

  flash(t: string): void {
    this.flashMsg = t;
    if (this.flashTimer) clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => (this.flashMsg = null), 3000);
  }

  close = (): void => {
    flyOut(this.rootEl, null);
    this.p().onclose(this.nav.dir);
  };


  private rowNameEl(): HTMLElement | null {
    return this.colEl?.querySelector<HTMLElement>('.row.cursor .name') ?? null;
  }

  private open(where: OpenWhere): void {
    const c = this.nav.current;
    if (c?.kind === 'note') {
      flyOut(this.rootEl, this.rowNameEl());
      this.p().onopen(c.note.id, where, this.rowNameEl());
    } else if (c?.kind === 'folder' && where === 'current') this.nav.right();
  }

  /** The preview's mini canvas / board was clicked: open that note. */
  openPreviewed = (): void => {
    const c = this.nav.current;
    if (c?.kind === 'note') this.p().onopen(c.note.id, 'current', this.rowNameEl());
  };

  private focusCurrent(): void {
    this.colEl?.focus({ preventScroll: true });
  }

  focusCol = async (): Promise<void> => {
    await tick();
    this.focusCurrent();
  };

  private runInitial(): void {
    switch (this.p().initial) {
      case 'create': return this.run({ kind: 'create' });
      case 'createCanvas':
        if (this.p().ops.offline()) return this.flash(t.flash.createNeedsServer);
        void this.openPrompt({ kind: 'create', text: '.canvas' }, true);
        return;
      case 'createBoard':
        if (this.p().ops.offline()) return this.flash(t.flash.createNeedsServer);
        void this.openPrompt({ kind: 'create', text: '', board: true });
        return;
      case 'newFolder':
        if (this.p().ops.offline()) return this.flash(t.flash.createNeedsServer);
        void this.openPrompt({ kind: 'create', text: '/' }, true);
        return;
      case 'rename': return this.run({ kind: 'rename' });
      case 'delete': return this.run({ kind: 'delete' });
      case 'filter': return void this.openFilter();
      case 'paste': return this.run({ kind: 'paste' });
      case 'folderStyle': return this.openStyle(true);
    }
  }

  // ---- keys -----------------------------------------------------------------

  onKey = (e: KeyboardEvent): void => {
    // Text fields (filter, prompt) handle their own keys.
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    // Buttons inside keep Enter / Space (Tab to them, then activate).
    if (t && t.tagName === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) return;
    e.stopPropagation();
    if (e.repeat && (this.pendingDelete || e.key === 'Enter' || (e.ctrlKey && (e.key === 'v' || e.key === 's')))) return e.preventDefault();
    if (this.pendingDelete) {
      e.preventDefault();
      if (e.key === 'y' || e.key === 'Y' || e.key === 'Enter') void this.confirmDelete();
      else if (e.key === 'n' || e.key === 'N' || e.key === 'Escape' || e.key === 'q') this.pendingDelete = null;
      return;
    }
    if (e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'v' || e.key === 's')) {
      e.preventDefault();
      this.open(e.key === 'v' ? 'vsplit' : 'hsplit');
      return;
    }
    if (e.key === 'Tab') return;
    if (e.key === 'Enter') {
      e.preventDefault();
      this.keymap.reset();
      this.pending = null;
      this.open('current');
      return;
    }
    const a = this.keymap.feed(e, 'explorer');
    this.pending = this.keymap.pending;
    if (!a) {
      // Keep the page from reacting (Cmd-keys stay the browser's).
      if (!e.metaKey && e.key.length === 1) e.preventDefault();
      return;
    }
    e.preventDefault();
    if (a.kind === 'pending') return;
    // Held: it moves, into folders too, and opens or changes nothing.
    if (e.repeat && !goesOn(a) && !(a.kind === 'open' && this.nav.current?.kind === 'folder')) return;
    if (e.repeat && a.kind === 'parent') return void this.nav.left(); // up to the book's root, not out of it
    this.run(a);
  };

  /** Keys that belong to the app, not the overlay. */
  appKey = (a: ShellAction): boolean => {
    switch (a.kind) {
      case 'palette':
      case 'command':
      case 'help':
      case 'settings':
      case 'book':
      case 'picker':
      case 'prevBook':
      case 'nextBook':
        this.p().onapp?.(a);
        return true;
    }
    return false;
  };

  private run(a: ShellAction): void {
    if (this.appKey(a)) return;
    const nav = this.nav;
    const { ops } = this.p();
    const page = this.col?.pageRows() ?? 10;
    switch (a.kind) {
      case 'move': nav.move(a.n); return;
      case 'halfPage': nav.move(a.dir * Math.ceil(page / 2)); return;
      case 'page': nav.move(a.dir * page); return;
      case 'top': nav.top(); return;
      case 'bottom': nav.bottom(); return;
      case 'parent':
        // Above the book root: Início on the open book (LUMI-144).
        if (!nav.left()) this.p().onapp?.({ kind: 'picker' });
        return;
      case 'open': {
        const n = nav.current;
        if (n?.kind === 'note') this.p().onopen(n.note.id, 'current', this.rowNameEl());
        else nav.right();
        return;
      }
      case 'edit': {
        const n = nav.current;
        if (n?.kind === 'note') this.p().onedit?.(n.note.id);
        return;
      }
      case 'historyBack': nav.historyBack(); return;
      case 'historyForward': nav.historyForward(); return;
      case 'home': nav.home(); return;
      case 'filter': void this.openFilter(); return;
      case 'nextMatch':
      case 'prevMatch':
        if (!nav.findNext(a.kind === 'nextMatch' ? 1 : -1)) this.flash(t.flash.noFilter);
        return;
      case 'clearOrBack':
        if (nav.filter) { nav.setFilter(''); this.filterOpen = false; }
        else this.close();
        return;
      case 'close': this.close(); return;
      case 'toggleHidden':
        nav.toggleHidden();
        this.flash(nav.showHidden ? t.flash.showingHidden : t.flash.hidingHidden);
        return;
      case 'togglePreview': this.showPreview = !this.showPreview; return;
      case 'refresh':
        ops.refresh?.();
        this.flash(t.flash.refreshing);
        return;
      case 'hints': this.hintsOpen = true; return;
      case 'menu': this.openMenuAtCursor(); return;
      case 'folderStyle': this.openStyle(); return;
      case 'create':
        if (ops.offline()) return this.flash(t.flash.createNotesNeedsServer);
        void this.openPrompt({ kind: 'create', text: '' });
        return;
      case 'rename': {
        const c = nav.current;
        if (!c) return;
        if (ops.offline() && !(c.kind === 'folder' && c.virtual)) return this.flash(t.flash.renameNeedsServer);
        void this.openPrompt({ kind: 'rename', entry: c, text: c.kind === 'folder' ? c.name : (c.note.title ?? c.name) });
        return;
      }
      case 'delete': {
        const c = nav.current;
        if (!c) return;
        if (c.kind === 'folder') {
          if (c.virtual) {
            nav.removeFolder(c.path);
            ops.folderGone?.(c.path);
            this.flash(fmt(t.flash.removedFolder, { name: c.name }));
          } else this.flash(t.flash.folderNotEmpty);
          return;
        }
        if (ops.offline()) return this.flash(t.flash.deleteNeedsServer);
        this.pendingDelete = c;
        return;
      }
      case 'yank': {
        const c = nav.current;
        if (c?.kind !== 'note') return this.flash(t.flash.yankNotesOnly);
        this.setYanked(c);
        this.flash(fmt(t.flash.yanked, { name: c.name }));
        return;
      }
      case 'paste': {
        const y = this.p().yanked;
        if (!y) return this.flash(t.flash.nothingYanked);
        if (ops.offline()) return this.flash(t.flash.pasteNeedsServer);
        void this.guarded(() => ops.paste(y, nav), fmt(t.flash.pasted, { name: y.name }));
        return;
      }
      default:
        return;
    }
  }

  // ---- file ops -------------------------------------------------------------

  private async guarded(f: () => Promise<void>, ok?: string): Promise<void> {
    this.busy = true;
    try {
      await f();
      if (ok) this.flash(ok);
    } catch (e) {
      this.flash((e as Error).message);
    } finally {
      this.busy = false;
    }
  }

  private async openFilter(): Promise<void> {
    this.filterOpen = true;
    await tick();
    this.filterInput?.focus();
    this.filterInput?.select();
  }

  onFilterKey = (e: KeyboardEvent): void => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      this.nav.setFilter('');
      this.filterOpen = false;
      void this.focusCol();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      this.filterOpen = this.nav.filter !== '';
      void this.focusCol();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      this.nav.move(e.key === 'ArrowDown' ? 1 : -1);
    }
  };

  private async openPrompt(p: FxPrompt, caretAtStart = false): Promise<void> {
    this.prompt = p;
    await tick();
    this.promptBar?.focus(caretAtStart);
  }

  confirmDelete = async (): Promise<void> => {
    const e = this.pendingDelete;
    this.pendingDelete = null;
    if (!e) return;
    await this.guarded(() => this.p().ops.remove(e), fmt(t.flash.deleted, { name: e.name }));
    void this.focusCol();
  };

  dropNote = async (key: string, target: Entry): Promise<void> => {
    const { ops } = this.p();
    if (target.kind !== 'folder' || !ops.move) return;
    if (ops.offline()) return this.flash(t.flash.moveNeedsServer);
    try {
      const msg = await ops.move(key, target);
      if (msg) this.flash(msg);
      this.nav.removeFolder(target.path);
    } catch (e) {
      const why = (e as Error).message;
      if (this.closed) toasts.push(why, 'warn', 20_000);
      else this.flash(why);
    }
  };

  // ---- folder style (SPEC-CORES-TIPOS §7.5) ----------------------------------

  /** `s` on a folder row (or, from the palette, the folder on screen). */
  private openStyle(fallbackToDir = false): void {
    const c = this.nav.current;
    let path: string;
    let name: string;
    if (c?.kind === 'folder') {
      path = c.path;
      name = c.name;
    } else if (fallbackToDir && this.nav.dir) {
      path = this.nav.dir;
      name = path.slice(path.lastIndexOf('/') + 1);
    } else {
      return this.flash(c || !fallbackToDir ? t.flash.styleFoldersOnly : t.flash.styleRootless);
    }
    this.styling = { path, name, anchor: c?.kind === 'folder' ? this.rowAnchor() : null };
  }

  /** Just under the cursor row; above it when the panel runs out. */
  private rowAnchor(): { top: number; left: number } | null {
    const row = this.colEl?.querySelector<HTMLElement>('.row.cursor');
    const box = this.rootEl?.getBoundingClientRect();
    if (!row || !box || !box.height) return null;
    const r = row.getBoundingClientRect();
    const h = 190;
    const below = r.bottom - box.top + 4;
    const top = below + h > box.height - 40 ? Math.max(8, r.top - box.top - h - 4) : below;
    return { top, left: Math.max(8, Math.min(r.left - box.left, box.width - 672)) };
  }

  /** The picker closed (`message`: saved / cleared). */
  closeStyle = (message?: string): void => {
    this.styling = null;
    if (message) this.flash(message);
    void this.focusCol();
  };

  // ---- context menu ---------------------------------------------------------

  private openMenu(x: number, y: number, entry: Entry | null): void {
    const { ops, yanked, bookName } = this.p();
    const items = menuFor(entry, { offline: ops.offline(), canPaste: !!yanked });
    const title = entry ? (entry.kind === 'note' ? (entry.note.title ?? entry.name) : entry.name + '/') : (this.nav.dir || bookName);
    this.menu = { x, y, items, entry, title };
  }

  private openMenuAtCursor(): void {
    const row = this.colEl?.querySelector<HTMLElement>('.row.cursor');
    const r = row?.getBoundingClientRect() ?? this.colEl?.getBoundingClientRect();
    this.openMenu((r?.left ?? 0) + 24, (r?.bottom ?? 0) + 2, this.nav.current ?? null);
  }

  onRowContext = (i: number, e: Entry, ev: MouseEvent): void => {
    this.nav.setCursor(i);
    this.openMenu(ev.clientX, ev.clientY, e);
  };

  onColumnContext = (ev: MouseEvent): void => {
    if ((ev.target as HTMLElement | null)?.closest('[role="option"]')) return;
    ev.preventDefault();
    this.openMenu(ev.clientX, ev.clientY, null);
  };

  runMenu = (it: MenuItem): void => {
    const e = this.menu?.entry ?? null;
    this.menu = null;
    if (it.action === 'openRight' || it.action === 'openBelow') {
      if (e?.kind === 'note') this.p().onopen(e.note.id, it.action === 'openRight' ? 'vsplit' : 'hsplit', this.rowNameEl());
      return;
    }
    if (it.action === 'copyLink') {
      if (e?.kind === 'note') this.p().ops.copyLink?.(e);
      return;
    }
    if (it.action === 'adopt') {
      if (e?.kind === 'note') adoptHost.open({ vaultID: e.note.vault_id, notePath: e.note.path, noteID: e.note.id });
      return;
    }
    if (it.action === 'newFolder' || it.action === 'newBoard') {
      if (this.p().ops.offline()) return this.flash(t.flash.createNeedsServer);
      if (it.action === 'newBoard') void this.openPrompt({ kind: 'create', text: '', board: true });
      else void this.openPrompt({ kind: 'create', text: '/' }, true);
      return;
    }
    this.run({ kind: it.action } as ShellAction);
  };

  closeMenu = (): void => {
    this.menu = null;
    void this.focusCol();
  };

  // ---- the footer legend ----------------------------------------------------

  /** A legend item was clicked: the same action its keys run. */
  legendAction = (it: LegendItem): void => {
    const d = it.do;
    if (!d) return;
    const [ns, arg] = [d.slice(0, d.indexOf(':')), d.slice(d.indexOf(':') + 1)];
    if (ns === 'shell') {
      this.run({ kind: arg } as ShellAction);
    } else if (ns === 'fx') {
      switch (arg) {
        case 'down': this.run({ kind: 'move', n: 1 }); break;
        case 'vsplit': this.open('vsplit'); return;
        case 'hsplit': this.open('hsplit'); return;
        case 'filterKeep': this.filterOpen = this.nav.filter !== ''; break;
        case 'filterClear': this.nav.setFilter(''); this.filterOpen = false; break;
        case 'promptSubmit': void this.promptBar?.submit(); return;
        case 'promptCancel': this.prompt = null; break;
        case 'confirmYes': void this.confirmDelete(); return;
        case 'confirmNo': this.pendingDelete = null; break;
      }
    }
    if (!this.prompt) void this.focusCol();
  };

  // ---- mouse ----------------------------------------------------------------

  /** Click selects (a folder enters); on a sheet a note opens. */
  pickCurrent = (i: number, e: Entry): void => {
    this.nav.setCursor(i);
    if (e.kind === 'folder') this.nav.right();
    else if (this.p().sheet) this.p().onopen(e.note.id, 'current', this.rowNameEl());
    void this.focusCol();
  };

  rowAction = (i: number, e: Entry, where: OpenWhere): void => {
    this.nav.setCursor(i);
    if (e.kind === 'note') this.p().onopen(e.note.id, where, this.rowNameEl());
  };

  dragNote = (on: boolean): void => {
    this.draggingOut = on;
    this.p().ondragnote?.(on);
  };

  openCurrent = (i: number, e: Entry): void => {
    this.nav.setCursor(i);
    if (e.kind === 'note') this.p().onopen(e.note.id, 'current', this.rowNameEl());
  };

  pickParent = (_i: number, e: Entry): void => {
    if (e.kind === 'folder') this.nav.goTo(e.path);
    else this.nav.goTo(parentDir(this.nav.dir) ?? '', e.key);
    void this.focusCol();
  };

  pickPreview = (_i: number, e: Entry): void => {
    const c = this.nav.current;
    if (c?.kind !== 'folder') return;
    this.nav.goTo(c.path, e.key);
    void this.focusCol();
  };

  up = (): void => {
    if (!this.nav.left()) return this.books();
    void this.focusCol();
  };

  /** Início on the open book (the head's Livros crumb, `h` at the root). */
  books = (): void => {
    this.p().onapp?.({ kind: 'picker' });
  };

  crumb = (path: string): void => {
    this.nav.goTo(path);
    void this.focusCol();
  };
}
