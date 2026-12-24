// Keys, actions, the command legend, the palette and the context menu
// of the book shell. One `runAction` table serves the keymap, the
// legend, the palette, the context menu and the explorer's app keys.

import { convCommand } from '../../lib/conv-event.ts';
import { untrack } from 'svelte';
import { viewLegend } from '../../lib/view-legend.svelte.ts';
import { setCmdlineOpener, setCommandRunner } from '../../lib/cmdline.ts';
import { vaults } from '../../lib/vaults.svelte.ts';
import { notes } from '../../lib/notes.svelte.ts';
import { books } from '../../lib/books.svelte.ts';
import { uiState } from '../../lib/uistate.svelte.ts';
import { editorSettings } from '../../lib/editor-settings.svelte.ts';
import { structuredFocus } from '../../lib/structured-mode.svelte.ts';
import { isEditableTarget } from '../../lib/shortcuts.ts';
import { goesOn, ShellKeymap, CHORD_TIMEOUT_MS, type ShellAction } from '../../lib/shell-keymap.ts';
import { PaneKeys, fallsThroughWithoutTarget, PANE_CHORD_MS } from '../../lib/pane-nav.ts';
import type { PreviewAction } from '../../lib/preview-keys.ts';
import { legendFor, contextForVimMode, type LegendContext, type LegendItem } from '../../lib/legend.ts';
import { effectiveSettings, appliedMappings, LEADER_TOKEN } from '../../lib/vim-config.ts';
import type { MenuContext, MenuItem } from '../../lib/context-actions.ts';
import { normalizePath, type Entry, type NoteEntry } from '../../lib/notetree.ts';
import type { NoteSummary } from '../../lib/types.ts';
import { panel } from '../../lib/panel.svelte.ts';
import { zen } from '../../lib/zen.svelte.ts';
import { readingUi, reading, readingEnabled } from '../../lib/reading/entry.svelte.ts';
import { holdKeyboard } from '../../lib/hold-keyboard.ts';
import { ShellMenu, ShellPalette, loadPaletteCommands } from './chunks.ts';
import tS from '../../lib/i18n/catalog/shell.ts';
import tn from '../../lib/i18n/catalog/nav.ts';
import { adoptHost } from '../../lib/projects2/adopt-host.svelte.ts';
import type { Workspace } from './workspace.svelte.ts';

/** What the menu is for; ShellMenu makes its items. `link`: a wikilink ("Converter em link markdown"). */
export type MenuState = { x: number; y: number; entry: Entry | null; title: string; ctx?: MenuContext; link?: { raw: string; fromPath: string } };

const PREVIEW_ALIASES: Record<string, PreviewAction> = {
  down: { kind: 'scroll', unit: 'line', n: 1 },
  halfDown: { kind: 'scroll', unit: 'half', n: 1 },
  top: { kind: 'top' },
  nextHeading: { kind: 'heading', dir: 1, n: 1 },
  find: { kind: 'find' },
  findNext: { kind: 'findNext', dir: 1 },
  yank: { kind: 'yank' },
  back: { kind: 'back' },
};

const SHELL_ALIASES: Record<string, ShellAction> = {
  down: { kind: 'move', n: 1 },
  halfDown: { kind: 'halfPage', dir: 1 },
};

/** `:` lines typed in the palette (reader / home): the pane ex commands. */
const EX_LINE = /^\s*(vs|vsp|vspl|vspli|vsplit|sp|spl|spli|split|on|onl|only|zo|zoo|zoom|clo|clos|close|q|quit|exp|expl|explo|explor|explore|Ex|books?)\b\s*(.*)$/;

export function noteEntryFor(n: NoteSummary | null | undefined): NoteEntry | null {
  if (!n) return null;
  const path = normalizePath(n.path || n.id + '.md');
  return { kind: 'note', key: 'n:' + n.id, name: n.title ?? path.split('/').pop() ?? n.id, path, note: n };
}

export class CommandController {
  readonly keymap = new ShellKeymap();
  readonly paneKeys = new PaneKeys();
  shellPending = $state<string | null>(null);
  panePending = $state(false);
  previewPending = $state<string | null>(null);
  paletteMode = $state<null | 'all' | 'command'>(null);
  /** Opened by the Space leader: a first `u` or `b` is `Space u`/`Space b`, not a search. */
  paletteLeader = $state(false);
  /** Leader keys the palette opens with (the editor's `Space n`). */
  paletteQuery = $state('');
  hintsOpen = $state(false);
  /** `F` / `Space H`: open in a split. */
  hintSplit = $state(false);
  /** Hint mode scope (the split preview's `f` labels only its links). */
  hintRoot = $state<(() => HTMLElement | null) | null>(null);
  menu = $state<MenuState | null>(null);
  /** Keys pressed while the palette or the menu still loads: theirs. */
  readonly early: string[] = [];
  private release: () => void = () => {};
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;

  readonly eff = $derived(effectiveSettings(editorSettings.value));

  readonly legendCtx: LegendContext = $derived.by(() => {
    const ws = this.ws;
    const ed = ws.edit;
    if (this.paletteMode) return 'palette';
    if (ws.explorer.fx) return 'float';
    if (ws.hover.current?.keyboard) return 'hover';
    if (ws.pane === 'home') return 'home';
    // A canvas / board has the keyboard: its own keys (Reading or Edit).
    const sf = structuredFocus.current;
    if (sf) return sf.kind === 'canvas' ? 'canvas' : 'board';
    const ap = ws.panes.activePane;
    if (ap === 'leaf') return ws.panes.info[ws.panes.activeLeafId]?.editing ? (this.eff.vim ? contextForVimMode(ed.vimState.mode) : 'insert') : 'reader';
    if (ed.mode && ed.session && ap === 'split') return 'preview';
    if (ed.mode && ed.session) return this.eff.vim ? contextForVimMode(ed.vimState.mode) : 'insert';
    return 'reader';
  });

  readonly legendPending = $derived.by(() => {
    const ctx = this.legendCtx;
    const ed = this.ws.edit;
    if (ctx === 'float' || ctx === 'books' || ctx === 'hover') return null;
    if (this.panePending) return '⌃w';
    if (ctx === 'preview') return this.previewPending;
    if (ed.mode && ctx !== 'reader') return ed.vimState.pending === this.eff.leader ? this.eff.leader : ed.vimState.pending;
    return this.shellPending;
  });

  readonly legendItems = $derived.by(() =>
    viewLegend.current && !this.paletteMode && !this.ws.explorer.fx ? viewLegend.current.items : legendFor(this.legendCtx, this.legendPending, {
      leader: this.eff.leader,
      escapeSequences: this.eff.escapeSequences,
      source: this.ws.edit.mode && editorSettings.value.editMode === 'source',
      split: this.ws.edit.mode && this.ws.edit.splitOn,
      panes: this.ws.panes.multiPane && editorSettings.value.paneNav,
      structuredMode: structuredFocus.current?.mode,
      leaderMaps: this.ws.edit.mode
        ? appliedMappings()
            .filter((m) => m.lhs.startsWith(LEADER_TOKEN))
            .map((m) => ({ keys: m.lhs.slice(LEADER_TOKEN.length), rhs: m.rhs }))
        : [],
    }),
  );

  readonly legendMode = $derived.by(() => {
    const ctx = this.legendCtx;
    if (viewLegend.current && !this.paletteMode && !this.ws.explorer.fx) return viewLegend.current.mode;
    if (ctx === 'float') return tS.mode.explorer;
    if (ctx === 'books') return tS.mode.books;
    if (ctx === 'hover') return tS.mode.preview;
    // The empty book (no note open), HOME2: pt-BR like Início's "INÍCIO".
    if (ctx === 'home') return tS.mode.book;
    if (ctx === 'canvas' || ctx === 'board') return structuredFocus.current?.mode === 'edit' ? tS.mode.edit : tS.mode.reading;
    // Vim modes (normal, insert, visual, replace) keep vim's own names.
    if (ctx === 'reader' || ctx === 'preview' || ctx === 'palette') return tS.mode[ctx];
    return ctx;
  });

  /** Loaded with the palette; the leader maps use it alone. */
  private commandsMod: typeof import('./palette-commands.ts') | null = null;
  /** The `:lumirun` that waits for them (one at most), and where it was asked. */
  private pendingRun = $state.raw<{ id: string; at: string } | null>(null);

  constructor(private readonly ws: Workspace) {}

  install(): void {
    // `Space ;` / `:lumi` from the editor open the command line here.
    $effect(() =>
      setCmdlineOpener((o) => {
        this.paletteQuery = o.mode === 'leader' ? o.keys : '';
        this.paletteMode = o.mode === 'leader' ? 'all' : 'command';
      }),
    );
    // `:lumirun <id>` (the vim leader maps `<leader>nt|it|tn`).
    $effect(() =>
      setCommandRunner((id) => {
        if (this.commandsMod) return untrack(() => this.runCommand(id));
        this.pendingRun = { id, at: untrack(() => this.place()) };
        return true;
      }),
    );
    // A layer whose chunk is still on its way owns the keyboard already:
    // what is typed meanwhile is kept for it (never the note's or vim's),
    // Esc gives up, and a failed load gives the keyboard back. The first
    // `:lumirun` holds it the same way, but its keys are nobody's.
    $effect(() => {
      const layer = this.paletteMode ? ShellPalette : this.menu ? ShellMenu : null;
      if (layer) {
        if (untrack(() => this.pendingRun)) this.dropRun();
        if (layer.ready) return;
        return (this.release = holdKeyboard({
          load: layer.preload,
          keys: this.early,
          giveUp: () => {
            this.closePalette();
            this.menu = null;
          },
        }));
      }
      const p = this.pendingRun;
      if (!p) return;
      const release = holdKeyboard({
        load: () => {
          const mod = loadPaletteCommands();
          void mod.then((m) => {
            this.commandsMod = m;
            if (this.pendingRun !== p) return;
            // Asked for there and then: not in another note, nor elsewhere in it.
            if (this.place() !== p.at || this.layerOpen()) return this.dropRun();
            this.pendingRun = null;
            release(); // the command finds the focus where it was
            if (!this.runCommand(p.id)) this.ws.flash(tS.ex.unavailable, 'warn');
          }, () => {});
          return mod;
        },
        giveUp: (why) => (why === 'click' ? this.dropRun() : (this.pendingRun = null)),
      });
      return release;
    });
    // The shell arms the configured vim leader (`<leader>z` = Modo zen).
    $effect(() => {
      this.keymap.leader = this.eff.leader;
    });
    // Assisted reading (SPEC-LEITURA): another layer taking the keyboard
    // pauses the pacer; leaving the note (or editing it) ends the session.
    $effect(() => {
      if (readingUi.active && this.layerOpen()) reading.pause?.();
    });
    $effect(() => {
      void notes.selectedID;
      const leave = this.ws.pane !== 'note' || this.ws.edit.mode;
      if (readingUi.active && leave && !this.ws.edit.splitOn) untrack(() => reading.exit?.());
    });
    // The Ctrl-w prefix expires like vim's other pending keys.
    $effect(() => {
      if (!this.panePending) return;
      const t = setTimeout(() => (this.panePending = this.paneKeys.pending), PANE_CHORD_MS + 20);
      return () => clearTimeout(t);
    });
  }

  /** The waiting `:lumirun` does not run any more, and says so. */
  private dropRun(): void {
    this.pendingRun = null;
    untrack(() => this.ws.flash(tS.toast.commandDropped, 'warn'));
  }

  /** The keys kept for the layer that is here now, which has the keyboard. */
  takeEarly(): string[] {
    this.release();
    return this.early.splice(0);
  }

  private runCommand(id: string): boolean {
    const c = this.commandsMod!.paletteCommands(this.ws).find((x) => x.id === id);
    c?.run();
    return !!c;
  }

  /** Book, pane, note and caret (a click elsewhere gives up by itself). */
  private place(): string {
    const { edit, panes } = this.ws;
    return JSON.stringify([books.active?.id, panes.activeLeafId, notes.selectedID, edit.mode, edit.editorRef?.editorView()?.state.selection.main.head]);
  }

  destroy(): void {
    this.pendingRun = null;
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
  }

  closePalette = (): void => {
    this.paletteMode = null;
    this.paletteQuery = '';
    this.paletteLeader = false;
  };

  resetPreviewKeys(): void {
    this.ws.edit.editorRef?.previewKeys.reset();
    this.previewPending = null;
  }

  overlayOpen(): boolean {
    return this.layerOpen() || !!this.ws.explorer.fx;
  }

  /** A layer other than the explorer has the keyboard (the empty-book
   *  guard waits for it, and for a template dialog, before bringing the
   *  explorer up). */
  modalOpen(): boolean {
    return this.layerOpen() || !!this.ws.templates.dialog;
  }

  private layerOpen(): boolean {
    const ws = this.ws;
    return !!(
      uiState.accountModal || uiState.accountSwitcher || uiState.createBookOpen || uiState.settings || uiState.helpOpen || uiState.themePickerOpen ||
      this.paletteMode || this.hintsOpen || this.menu || ws.links.dialog || ws.creating || ws.projectPick
    );
  }

  private syncPending(): void {
    this.shellPending = this.keymap.pending;
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    if (this.shellPending && this.keymap.chord) {
      this.pendingTimer = setTimeout(() => (this.shellPending = this.keymap.pending), CHORD_TIMEOUT_MS + 20);
    }
  }

  // ---- keys -----------------------------------------------------------------

  handleKey = (e: KeyboardEvent): void => {
    const ws = this.ws;
    const ed = ws.edit;
    // Cmd/Ctrl+S: refresh after the live save, regardless of focus.
    if (ed.mode && (e.metaKey || e.ctrlKey) && e.key === 's') {
      e.preventDefault();
      void ed.save();
      return;
    }

    // The hover card's keys (and its Esc) are routed by HoverController
    // from a capture listener, before this runs (SPEC-PARTE2 §4.1).

    if (this.overlayOpen()) return;

    // A component (CodeMirror/vim, a form control, a board / canvas)
    // already handled it — including the second key of a Ctrl-w chord
    // (canvas Ctrl-w f), so the shell's chord ends too.
    if (e.defaultPrevented) {
      if (this.paneKeys.pending) {
        this.paneKeys.reset();
        this.panePending = false;
      }
      return;
    }
    // A task checkbox (focused by a click or a hint) is not text entry:
    // the reader keys keep working around it.
    const taskBox = (e.target as HTMLElement | null)?.matches?.('input[type="checkbox"][data-task]') ?? false;
    if (isEditableTarget(e.target) && !taskBox) return;

    // Assisted reading owns the keyboard while a mode is open: the leader is
    // suspended (exception E13) and every key it does not name falls through.
    if (readingUi.active && reading.key?.(e)) return;

    // Pane navigation: Ctrl-h/j/k/l, Ctrl-w h/j/k/l/w/p. (The editor
    // routes its own, vim-mode aware, see NoteEditor.)
    const pk = this.paneKeys.feed(e, { ctrlHjkl: editorSettings.value.paneNav, panel: panel.open });
    this.panePending = this.paneKeys.pending;
    if (pk) {
      if (pk.kind === 'win') {
        e.preventDefault();
        ws.panes.runWin(pk.cmd);
        return;
      }
      if (pk.kind !== 'nav' || ws.panes.navigate(pk.dir) || !fallsThroughWithoutTarget(pk)) {
        e.preventDefault();
        return;
      }
    }

    // The split preview, focused, is a keyboard reader.
    if (ed.mode && ws.panes.activePane === 'split') {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K' || e.key === 'e' || e.key === 'E')) {
        // fall through to the palette / reading toggles below
      } else {
        this.handlePreviewKey(e);
        return;
      }
    }

    // Cmd/Ctrl+K: palette (in the editor CodeMirror takes it for links).
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      this.paletteMode = 'all';
      return;
    }

    // Cmd/Ctrl+E toggles reading <-> editing (Obsidian). Inside the
    // editor CodeMirror handles it first; this covers focus elsewhere.
    if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key === 'e' || e.key === 'E')) {
      if (e.repeat) return e.preventDefault();
      if (e.shiftKey) {
        e.preventDefault();
        editorSettings.toggleEditMode();
        return;
      }
      if (ed.mode) {
        e.preventDefault();
        ed.exit();
        return;
      }
      const target = ws.noteUnderFocus();
      if (target) {
        e.preventDefault();
        void ed.editNote(target);
      }
      return;
    }

    // In edit mode, leaving is an explicit command only (Done button,
    // Mod-Enter, Mod-E, vim :q) — never a stray Esc.
    if (ed.mode && ws.panes.activePane !== 'leaf') return;

    // Enter / Space on a focused button or link keep their meaning.
    const t = e.target as HTMLElement | null;
    // Inside app-like pane views (project tabs, calendar, agenda, issue)
    // Space stays the leader on their row buttons too.
    if ((e.key === 'Enter' || (e.key === ' ' && !t?.closest?.('[data-space-leader]'))) && t?.matches?.('button, a[href], [role="button"]')) return;

    const action = this.keymap.feed(e, 'reader');
    this.syncPending();
    if (!action) return;
    e.preventDefault();
    if (action.kind === 'pending' || (e.repeat && !goesOn(action))) return;
    this.runAction(action);
  };

  private handlePreviewKey(e: KeyboardEvent): void {
    const ws = this.ws;
    const t = e.target as HTMLElement | null;
    // Tab / Enter on a focused link or button keep their native meaning.
    if (e.key === 'Tab') return;
    // They come with the editor the preview is beside.
    const keys = ws.edit.editorRef?.previewKeys;
    if (!keys) return;
    const a = keys.feed(e);
    this.previewPending = keys.pending;
    if (!a) return;
    if (a.kind === 'open' && !(t && t.matches('a[href], button, input[data-task]'))) return;
    e.preventDefault();
    if (a.kind === 'pending') return;
    const primary = ws.panes.primaryLeaf;
    switch (a.kind) {
      case 'back':
        if (e.key === 'Escape' && ws.edit.splitRef?.clearFind()) return;
        void ws.panes.focusPaneEl('editor', 'split');
        return;
      case 'hints':
        this.openHints(() => ws.edit.splitRef?.previewElement() ?? null);
        return;
      case 'yank':
        void ws.copyPreviewText();
        return;
      case 'help':
        uiState.helpOpen = true;
        return;
      case 'command':
        this.paletteMode = 'command';
        return;
      case 'floatExplorer':
        ws.explorer.open();
        return;
      case 'hover':
        ws.hover.key(ws.readerLinkTarget(), null, ws.leafPath(primary));
        return;
      case 'follow': {
        const l = ws.readerLinkTarget();
        if (l) ws.followLink(l.href, 'current', ws.leafPath(primary), l.wiki);
        return;
      }
      default:
        ws.edit.splitRef?.run(a);
    }
  }

  /** `Space v r`, `:ler`, the palette: open assisted reading on the note
   *  in view (lazy: lib/reading/launch.ts). */
  startReading = (): void => {
    if (!readingEnabled() || readingUi.active) return;
    void import('../../lib/reading/launch.ts').then((m) => m.launch(this.ws, () => this.openHints(null)));
  };

  openHints(root: (() => HTMLElement | null) | null = null, split = false): void {
    // The topmost layer only: the side panel when it holds the keyboard.
    this.hintRoot = root ?? (panel.focused ? () => document.querySelector<HTMLElement>('[data-testid="side-panel"]') : null);
    this.hintSplit = split;
    this.hintsOpen = true;
  }

  /** Once per device: `f` used to page down in the reader. */
  private noteHintsMoved(): void {
    try {
      if (localStorage.getItem('lumi.hints.moved')) return;
      localStorage.setItem('lumi.hints.moved', '1');
    } catch {
      return;
    }
    this.ws.flash(tn.hints.notice);
  }

  closeHints = (): void => {
    this.hintsOpen = false;
    this.hintRoot = null;
  };

  // ---- actions --------------------------------------------------------------

  /** Reader keys in a secondary pane; false = not pane-specific. */
  private runLeafAction(a: ShellAction): boolean {
    const ws = this.ws;
    const id = ws.panes.activeLeafId;
    const h = ws.panes.refs[id];
    if (!h) return false;
    switch (a.kind) {
      case 'edit': void h.enterEdit(); return true;
      case 'close': ws.panes.closeLeaf(id); return true;
      case 'yank': {
        const el = h.element()?.querySelector('.md-body');
        const sel = window.getSelection?.()?.toString();
        void navigator.clipboard?.writeText(sel || el?.textContent || '').then(() => ws.flash(sel ? tS.toast.copiedSelection : tS.toast.copiedNoteText), () => ws.flash(tS.toast.clipboardUnavailable, 'warn'));
        return true;
      }
      case 'rename':
      case 'open':
        return true;
      default:
        return false;
    }
  }

  runAction = (a: ShellAction): void => {
    const ws = this.ws;
    const ex = ws.explorer;
    if (ws.panes.activePane === 'leaf' && this.runLeafAction(a)) return;
    const home = ws.pane === 'home';
    switch (a.kind) {
      // No note open: the book is a quiet backdrop and the explorer is
      // its list, so a motion opens it (HOME2, owner 2026-12-03).
      case 'move':
        if (home) ex.open();
        else ws.scrollNote(60 * a.n);
        return;
      case 'halfPage':
        if (home) ex.open();
        else ws.scrollNote(a.dir > 0 ? 'half' : '-half');
        return;
      case 'page':
        if (home) ex.open();
        else ws.scrollNote(a.dir > 0 ? 'page' : '-page');
        return;
      case 'top':
        if (home) ex.open({ root: true });
        else ws.scrollNote('top');
        return;
      case 'bottom':
        if (home) ex.open();
        else ws.scrollNote('bottom');
        return;
      // h / ← / ⌫ / -: the explorer, at this note (vim-vinegar's `-`).
      case 'parent':
      case 'floatExplorer':
        ex.open();
        return;
      case 'open':
        if (home) ex.open();
        return;
      case 'historyBack':
      case 'historyForward': {
        // The pane's own history (SPEC-NAVEGACAO §1.4: H / L stay aliases).
        if (ws.nav) {
          ws.nav.move(a.kind === 'historyBack' ? -1 : 1);
          return;
        }
        const id = a.kind === 'historyBack' ? ws.noteHistory.goBack() : ws.noteHistory.goForward();
        if (id) ws.openIn(id, 'current', ws.panes.primaryLeaf, { history: false });
        else ws.flash(a.kind === 'historyBack' ? tS.toast.noEarlierNote : tS.toast.noLaterNote);
        return;
      }
      case 'home':
        ex.open({ root: true });
        return;
      case 'filter':
        ex.open({ initial: 'filter' });
        return;
      // q / Esc on the empty book: back to Início (no dead ends).
      case 'close':
        if (!home) ws.panes.closeLeaf();
        else books.openHome();
        return;
      case 'clearOrBack':
        if (home) books.openHome();
        return;
      case 'create':
        ex.beginCreate();
        return;
      case 'rename':
        ex.beginRename();
        return;
      case 'delete':
        ex.beginDelete();
        return;
      case 'yank':
        if (!home) void ws.copyNoteText();
        return;
      case 'paste':
        ex.open({ initial: 'paste' });
        return;
      // Palette "Estilo da pasta…": the open note's folder (SPEC-CORES-TIPOS §7.5).
      case 'folderStyle':
        ex.open({ initial: 'folderStyle' });
        return;
      case 'refresh':
        void notes.refresh();
        ws.flash(tS.toast.refreshing);
        return;
      case 'edit': {
        const target = ws.noteUnderFocus();
        if (target && ws.edit.mode && ws.edit.session?.noteID === target) void ws.panes.focusPaneEl('editor');
        else if (target) void ws.edit.editNote(target);
        else if (home) ex.open();
        return;
      }
      case 'palette':
        this.paletteLeader = true;
        this.paletteMode = 'all';
        return;
      case 'command':
        this.paletteMode = 'command';
        return;
      case 'help':
        uiState.helpOpen = true;
        return;
      case 'settings':
        uiState.openSettings('landing');
        return;
      case 'book':
        books.openShortcut(a.n);
        return;
      case 'picker':
        ex.openBooks();
        return;
      case 'prevBook':
      case 'nextBook':
        ws.cycleBook(a.kind === 'nextBook' ? 1 : -1);
        return;
      case 'hints':
        this.openHints(null);
        this.noteHintsMoved();
        return;
      case 'menu':
        this.openMenuAtCursor();
        return;
      case 'hover':
        ws.hover.key(ws.readerLinkTarget(), null, ws.leafPath());
        return;
      case 'zen':
        zen.toggle();
        return;
      case 'comment':
        convCommand({ compose: true });
        return;
      case 'follow': {
        const l = ws.readerLinkTarget();
        if (!l) return ws.flash(tS.toast.noLinkToFollow, 'warn');
        ws.followLink(l.href, 'current', ws.leafPath(), l.wiki);
        return;
      }
    }
  };

  // ---- legend ---------------------------------------------------------------

  onLegendAction = (it: LegendItem): void => {
    const ws = this.ws;
    const d = it.do;
    if (!d) return;
    const i = d.indexOf(':');
    const ns = d.slice(0, i);
    const arg = d.slice(i + 1);
    if (ns === 'shell') {
      // A click on the legend's `space` opens a search, not the leader.
      if (arg === 'palette') this.paletteMode = 'all';
      else this.runAction(SHELL_ALIASES[arg] ?? ({ kind: arg } as ShellAction));
      return;
    }
    if (ns === 'preview') {
      const a = PREVIEW_ALIASES[arg];
      if (a.kind === 'back') void ws.panes.focusPaneEl('editor', 'split');
      else if (a.kind === 'yank') void ws.copyPreviewText();
      else ws.edit.splitRef?.run(a);
      return;
    }
    if (ns === 'vim' || ns === 'ex') {
      ws.edit.editorRef?.run(d);
      return;
    }
    const pn = ws.panes;
    switch (arg) {
      case 'hints':
        this.openHints(this.legendCtx === 'preview' ? () => ws.edit.splitRef?.previewElement() ?? null : null);
        return;
      case 'panes': pn.navigate('w'); return;
      case 'vsplit': pn.runWin('vsplit'); return;
      case 'hsplit': pn.runWin('split'); return;
      case 'closePane': pn.runWin('close'); return;
      case 'onlyPane': pn.runWin('only'); return;
      case 'zoomPane': pn.runWin('zoom'); return;
      case 'equalPanes': pn.runWin('equal'); return;
      case 'explorer': ws.explorer.open(); return;
      case 'books': ws.explorer.openBooks(); return;
      case 'accounts': uiState.accountSwitcher = true; return;
      case 'readPreview': void pn.focusPaneEl('split'); return;
      case 'menu': this.openMenuAtCursor(); return;
      case 'reading': ws.edit.exitAnimated(); return;
      case 'toggleMode': editorSettings.toggleEditMode(); return;
      case 'settings': uiState.openSettings('landing'); return;
    }
  };

  /** `:` lines typed in the palette (reader / home): the pane ex
   *  commands. true = handled. */
  runExLine = (line: string): boolean => {
    // A project tab / the calendar that had the keyboard runs its own first.
    if (viewLegend.runEx(line)) return true;
    if (/^\s*zen\s*$/.test(line)) {
      zen.toggle();
      return true;
    }
    // SPEC-LEITURA §6: :ler / :read [mode], :ppm N (behind appearance.reading.enabled; lazy)
    if (readingEnabled() && /^\s*(?:ler|read|ppm)(?:\s|$)/.test(line)) {
      void import('../../lib/reading/ex.ts').then((m) => m.runReadingEx(line, this.startReading));
      return true;
    }
    // SPEC-SETTINGS §7.8: :settings [section | id | unique id suffix]
    const st = /^\s*(?:settings|configura[cç][oõ]es)(?:\s+(.+?))?\s*$/.exec(line);
    if (st) {
      uiState.openSettingsArg(st[1] ?? '');
      return true;
    }
    // Início (HOME.md): :inicio, :início, :home
    if (/^\s*(in[ií]cio|home)\s*$/.test(line)) {
      books.openHome();
      return true;
    }
    // SPEC-DATES: :agenda, :calendario, :hoje
    const app = /^\s*(v)?(agenda|calend[aá]rio)\s*$/.exec(line);
    if (app) {
      this.ws.openApp(app[2] === 'agenda' ? 'agenda' : 'calendar', { split: !!app[1] });
      return true;
    }
    // SPEC-PROJECTS §4: :projeto, :backlog, :sprint, :roadmap, :issues, :relatorios
    const pv = /^\s*(v)?(projeto|project|backlog|sprint|roadmap|issues|relat[oó]rios|reports|plan)\s*$/.exec(line);
    if (pv) {
      const w = pv[2];
      const view = w.startsWith('proj') ? 'home' : w.startsWith('relat') || w === 'reports' ? 'reports' : w === 'plan' ? 'backlog' : (w as 'backlog' | 'sprint' | 'roadmap' | 'issues');
      void this.ws.openProject(view, { split: !!pv[1], plan: w === 'plan' });
      return true;
    }
    if (/^\s*(hoje|today|daily)\s*$/.test(line)) {
      void this.ws.openToday();
      return true;
    }
    // `:issue adopt` / `:issue release`: the open note becomes an issue (and back).
    const ia = /^\s*issue\s+(adopt|release)\s*$/i.exec(line);
    if (ia && notes.selected) {
      adoptHost.open({ vaultID: notes.selected.vault_id, notePath: notes.selected.path, noteID: notes.selected.id, mode: ia[1].toLowerCase() as 'adopt' | 'release' });
      return true;
    }
    const lk = /^\s*links?\b\s*(.*)$/.exec(line);
    if (lk) {
      this.ws.links.runEx(lk[1]);
      return true;
    }
    const m = EX_LINE.exec(line);
    if (!m) return false;
    const pn = this.ws.panes;
    const cmd = m[1];
    const arg = m[2].trim();
    if (cmd.startsWith('vs')) pn.runWin('vsplit', { arg });
    else if (cmd.startsWith('sp')) pn.runWin('split', { arg });
    else if (cmd.startsWith('on')) pn.runWin('only');
    else if (cmd.startsWith('zo')) pn.runWin('zoom');
    else if (cmd.startsWith('clo') || cmd === 'q' || cmd === 'quit') pn.runWin('close');
    else if (cmd.startsWith('book')) this.ws.explorer.openBooks();
    else this.ws.explorer.open();
    return true;
  };

  // ---- context menu (the open note) -----------------------------------------

  private openMenu(x: number, y: number, entry: Entry | null): void {
    const ctx: MenuContext = { offline: this.ws.structuralOffline, canPaste: !!this.ws.explorer.yanked, reader: true };
    const title = entry ? (entry.kind === 'note' ? (entry.note.title ?? entry.name) : entry.name + '/') : (vaults.selected?.name ?? tS.menu.book);
    this.menu = { x, y, ctx, entry, title };
  }

  onReaderContext = (ev: MouseEvent): void => {
    const t = ev.target as HTMLElement | null;
    // A wikilink: "Converter em link markdown" (links contract §3).
    const wl = t?.closest<HTMLElement>('a.md-wikilink[data-wiki-link]');
    if (wl && this.ws.pane === 'note' && !this.ws.readOnlyBook && !wl.closest('.hover-card, .md-tx-body')) {
      const raw = wl.getAttribute('data-wiki-link') ?? '';
      const fromPath = wl.closest<HTMLElement>('[data-note-path]')?.dataset.notePath ?? notes.selected?.path ?? '';
      if (raw && fromPath) {
        ev.preventDefault();
        this.menu = {
          x: ev.clientX,
          y: ev.clientY,
          title: `[[${raw}]]`,
          entry: null,
          link: { raw, fromPath },
        };
        return;
      }
    }
    // Keep the browser menu on links, images, selections and fields.
    if (this.ws.pane !== 'note' || this.ws.edit.mode || t?.closest('a, img, input, textarea, [contenteditable]') || window.getSelection?.()?.toString()) return;
    const entry = noteEntryFor(notes.selected);
    if (!entry) return;
    ev.preventDefault();
    this.openMenu(ev.clientX, ev.clientY, entry);
  };

  openMenuAtCursor(): void {
    if (this.ws.pane !== 'note') return;
    const entry = noteEntryFor(notes.selected);
    const r = this.ws.readerEl()?.getBoundingClientRect();
    if (entry) this.openMenu((r?.left ?? 0) + 48, (r?.top ?? 0) + 48, entry);
  }

  /** `menu`: the one the item was in, closed by now. */
  runMenu = (it: MenuItem, menu: MenuState | null): void => {
    switch (it.action) {
      case 'copyLink': {
        const e = menu?.entry ?? noteEntryFor(notes.selected);
        if (e?.kind === 'note') this.ws.copyLinkTo(e, notes.selected?.path ?? '');
        return;
      }
      case 'convertLink': {
        const l = menu?.link;
        if (l) void this.ws.links.convertOne(l.raw, l.fromPath);
        return;
      }
      case 'adopt': {
        const e = menu?.entry ?? noteEntryFor(notes.selected);
        if (e?.kind === 'note') adoptHost.open({ vaultID: e.note.vault_id, notePath: e.note.path, noteID: e.note.id });
        return;
      }
      case 'newFolder':
        this.ws.explorer.beginNewFolder();
        return;
      case 'newBoard':
        this.ws.explorer.beginCreateBoard();
        return;
      default:
        this.runAction({ kind: it.action } as ShellAction);
    }
  };
}
