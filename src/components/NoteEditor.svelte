<script lang="ts">
  import { onMount, onDestroy, untrack } from 'svelte';
  import { registerVimEx, bindExHandlers, focusExHandlers, releaseExHandlers, type ExHandlers } from '../lib/editor-ex.ts';
  import { EDITOR_THEME } from '../lib/editor-theme.ts';
  import {
    EditorView,
    keymap,
    lineNumbers,
    highlightActiveLine,
    highlightActiveLineGutter,
    drawSelection,
    type ViewUpdate,
  } from '@codemirror/view';
  import { EditorState, Compartment, Prec, type Extension } from '@codemirror/state';
  import { defaultKeymap } from '@codemirror/commands';
  import { searchKeymap } from '@codemirror/search';
  import { completionStatus } from '@codemirror/autocomplete';
  import { lumiMarkdown, loadHTMLSupport, hasHTML } from '../lib/markdown-lang.ts';
  import { languages } from '@codemirror/language-data';
  import { syntaxHighlighting, indentUnit, codeFolding, foldGutter } from '@codemirror/language';
  import { yankFlash } from '../lib/yank-flash.ts';
  import { remoteFlash, observeRemoteEdits } from '../lib/remote-flash.ts';
  import { remoteActivity } from '../lib/remote-activity.svelte.ts';
  import { editorKeymap, vimInsertKeys } from '../lib/editor-keys.ts';
  import { yUndoExtension, yUndoKeymap, yUndo, yRedo } from '../lib/editor-undo.ts';
  import { tableKeys, inTable, runTableCommandLazy } from '../lib/table-keys.ts';
  import { TABLE_CHORDS } from '../lib/table-commands.ts';
  import { Vim, vim, getCM } from '@replit/codemirror-vim';
  import { ySync, ySyncFacet, YSyncConfig } from 'y-codemirror.next';
  import { pairSafeEdits } from '../lib/pair-safe-edits.ts';
  import { freezeWhen, readOnlyYSync } from '../lib/read-only-sync.ts';
  import { remoteCaretGlide } from '../lib/remote-caret-glide.ts';
  import { remotePresence, publishPresenceMode, type PresenceAwareness } from '../lib/remote-presence.ts';
  import { localPeerMode } from '../lib/presence-shape.ts';
  import type { EditorSession } from '../lib/editor-session.svelte.ts';
  import { taskStatuses as taskStatuses_ } from '../lib/task-statuses.svelte.ts';
  import { suggestionsOn, suggestProviders, type EditorSettings } from '../lib/editor-settings.ts';
  import type { NoteSummary } from '../lib/types.ts';
  import { applyVimConfig, appliedMappings, effectiveSettings, feedLeader, leaderKeyName, type EffectiveSettings } from '../lib/vim-config.ts';
  import { openCmdline, openLeader, runShellCommand, spaceChordStep } from '../lib/cmdline.ts';
  import { CHORD_TIMEOUT_MS } from '../lib/shell-keymap.ts';
  let spaceArmed = false;
  let spaceTimer: ReturnType<typeof setTimeout> | undefined;
  /** `Space |` was typed in a table: the next key is a table command. */
  let tableArmed = false;
  /** `Space y` armed: `h` / `b` copy a heading / block link (SPEC-PARTE2 §14). */
  let yArmed = false;
  import { panel } from '../lib/panel.svelte.ts';
  import { maybeWorkspace } from '../views/vault/context.ts';
  import { jumpsLeft } from '../lib/nav/jumps.ts';
  import { NavKeymap } from '../lib/nav/nav-keys.ts';
  import { liveFrontmatter } from '../lib/live-frontmatter.ts';
  import { PaneKeys, editorPaneRoute, fallsThroughWithoutTarget, vimMidCommand, type PaneDir, type VimModeName, type WinCmd } from '../lib/pane-nav.ts';
  import { linkAt, wikiDetail, type LinkAt, type OpenWhere } from '../lib/link-open.ts';
  import { PreviewKeymap } from '../lib/preview-keymap.ts';
  import { livePreview, noteLinkHandler, liveTransclusion, liveTaskStatuses, tableGridUndo, wikiCandidates, linkKindIcon, liveRefresh, pickStatusAt, taskMarkerOnLine } from '../lib/live-preview.ts';
  // Link kind icons (SPEC-CORES-TIPOS §8) load after the first paint: the
  // kind tables stay out of the editor chunk; Live rebuilds once on arrival.
  let linkKinds: typeof import('../lib/link-kind.ts') | null = null;
  let linkKindsLoading = false;
  function loadLinkKinds(): void {
    if (linkKindsLoading) return;
    linkKindsLoading = true;
    void import('../lib/link-kind.ts').then((m) => {
      linkKinds = m;
      view?.dispatch({ effects: liveRefresh.of(null) });
    });
  }
  import type { TaskStatus } from '@lumi/lfm/status';
  import { getTranscludeHost } from '../lib/transclusion/host.svelte.ts';
  import { attachmentUploads } from '../lib/attachments/editor.ts';
  import { toasts } from '../lib/toasts.svelte.ts';
  import { linkHelper, insertLink, releaseSuggest, type LinkHelperDeps } from '../lib/link-helper.ts';
  import { relativeLineNumbers } from '../lib/editor-gutter.ts';
  import { countWords, type EditorStats } from '../lib/textstats.ts';
  import { lumiHighlightStyle } from '../lib/editor-highlight.ts';
  import te from '../lib/i18n/catalog/editor.ts';

  type Props = {
    session: EditorSession;
    settings: EditorSettings;
    /** Explicit "leave the editor" command (vim `:q`, Mod-Enter,
     *  Mod-E → reading view). Esc is NOT an exit: in vim it leaves
     *  insert mode. */
    onexit?: () => void;
    onopensettings?: (arg?: string) => void;
    ontogglemode?: () => void;
    /** Toggle the split preview (`:preview split`, `<leader>p`). */
    ontogglesplit?: () => void;
    onstats?: (s: EditorStats) => void;
    /** Notes of the book (link helper candidates). */
    notes?: () => readonly NoteSummary[];
    /** Path of this note (links are relative to it). */
    notePath?: () => string;
    /** Open a relative note link (Ctrl/Cmd+click in Live Preview). */
    onopennote?: (href: string) => void;
    /** Vim mode + pending keys, for the command legend. */
    onvimstate?: (s: { mode: string; pending: string | null; sub?: string | null }) => void;
    /** Pane navigation (Ctrl-h/j/k/l, Ctrl-w …) in NORMAL/VISUAL.
     *  Returns false when no pane lies that way. */
    onpane?: (dir: PaneDir) => boolean;
    /** A `Ctrl-w` prefix is armed / done (legend). */
    onpanepending?: (pending: boolean) => void;
    /** `:q`: close this pane when there are several; else leave the
     *  editor (defaults to `onexit`). */
    onquit?: () => void;
    /** `Ctrl-w v/s/q/o/=/f/F/</>/+/-` and `:vsplit`/`:split [note]`/
     *  `:only`/`:close`. `link` is the link under the cursor (for f/F). */
    onwin?: (cmd: WinCmd, o: { link: LinkAt | null; arg?: string }) => void;
    /** Follow a link (gf / Enter on a link in NORMAL; Cmd/Ctrl-click in
     *  Live Preview). */
    onfollow?: (link: LinkAt, where: OpenWhere) => void;
    /** `K` on a link: the hover card, anchored at `rect`. */
    onhover?: (link: LinkAt, rect: { left: number; top: number; bottom: number }) => void;
    /** `-` / `<leader>e` / `:explore`: the floating explorer. */
    onexplore?: () => void;
    /** The editor got focus (pane focus tracking). */
    onfocus?: () => void;
    /** `:links convert [book]`. */
    onlinks?: (arg: string) => void;
    /** 1-based line for the cursor when the view mounts (e.g. the line
     *  of a canvas JSON error). */
    initialLine?: number | null;
    /** The note's book's task status registry when it is not the open
     *  book (a cross-book pane, SPEC-PARTE2 §3.1). */
    taskStatuses?: () => readonly TaskStatus[] | null;
    /** The side panel's body editor (SPEC-QUADRO-VIVO §11): the frontmatter
     *  is hidden and read-only (the panel's header shows it). */
    panelWindow?: boolean;
    /** Where the caret starts, read from the text at mount; `insert` /
     *  `append` enter vim Insert before / after it ("Reading first"). */
    initialCaret?: ((text: string) => { pos: number; mode: 'normal' | 'insert' | 'append' } | null) | null;
    /** `Esc` in idle Normal (or with vim off): the panel reads again
     *  (`panel.body.read`, SPEC-KEYMAP §4.13). */
    onidleesc?: () => void;
  };

  const { session, settings, onexit, onopensettings, ontogglemode, ontogglesplit, onstats, notes, notePath, onopennote, onvimstate, onpane, onpanepending, onquit, onwin, onfollow, onhover, onexplore, onfocus, onlinks, initialLine = null, taskStatuses, panelWindow = false, initialCaret = null, onidleesc }: Props = $props();
  const escKeys = new NavKeymap();
  const paneKeys = new PaneKeys();

  // The vimrc's `set` options override the device settings while vim
  // is on; leader + maps come from the same parse.
  const eff: EffectiveSettings = $derived(effectiveSettings(settings));

  let container: HTMLDivElement | null = $state(null);

  let view: EditorView | null = null;

  const vimC = new Compartment();
  const gutterC = new Compartment();
  const wrapC = new Compartment();
  const previewC = new Compartment();
  const tabC = new Compartment();
  const fontC = new Compartment();
  const activeLineC = new Compartment();
  const keysC = new Compartment();
  const langC = new Compartment();
  const helperC = new Compartment();
  const frozenC = new Compartment();
  // HTML highlighting inside markdown loads only once a note holds HTML
  // (lib/markdown-lang.ts keeps lang-html out of the editor chunk).
  let htmlWanted = false;
  function wantHTML(): void {
    if (htmlWanted) return;
    htmlWanted = true;
    void loadHTMLSupport().then((h) => {
      if (view) view.dispatch({ effects: langC.reconfigure(lumiMarkdown(languages, h)) });
    }, () => {});
  }

  function baseKeys(s: EffectiveSettings): Extension {
    const insert = s.vim ? vimInsertKeys((v) => !!(getCM(v)?.state.vim as { insertMode?: boolean } | undefined)?.insertMode) : [];
    return keymap.of([...insert, ...yUndoKeymap(s.vim), ...editorKeymap(defaultKeymap, s.vim), ...searchKeymap]);
  }

  function vimExt(s: EffectiveSettings): Extension {
    // No vim status panel: the mode pill lives in the status bar and
    // pending keys in the legend. `:` and `/` still open their prompt.
    return s.vim ? vim({ status: false }) : [];
  }
  function foldMarker(open: boolean): HTMLElement {
    const el = document.createElement('span');
    el.className = 'cm-fold-marker';
    el.dataset.open = String(open);
    el.title = open ? te.fold : te.unfold;
    el.innerHTML = '<svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true"><path d="M5.5 3.5 10 8l-4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    return el;
  }
  function gutterExt(s: EffectiveSettings): Extension {
    const gutterOn = s.editMode !== 'live' || s.lineNumbersInLive;
    const numbers = !gutterOn ? [] : s.relativeLineNumbers ? relativeLineNumbers() : s.lineNumbers ? lineNumbers() : [];
    // Fold chevrons in Source (headings, lists, code); they show on hover.
    const folds = s.editMode === 'source' ? foldGutter({ markerDOM: foldMarker }) : [];
    const active = gutterOn && (s.lineNumbers || s.relativeLineNumbers) ? highlightActiveLineGutter() : [];
    return [numbers, folds, active];
  }
  function wrapExt(s: EffectiveSettings): Extension {
    return s.lineWrapping ? EditorView.lineWrapping : [];
  }
  function previewExt(s: EffectiveSettings): Extension {
    return s.editMode === 'live' ? livePreview(taskStatuses_.heading(session.vaultID)) : [];
  }
  function tabExt(s: EffectiveSettings): Extension {
    return [EditorState.tabSize.of(s.tabSize), indentUnit.of(s.indentWithSpaces ? ' '.repeat(s.indentWidth) : '\t')];
  }
  function fontExt(s: EffectiveSettings): Extension {
    // Live Preview = the reader's prose size, scaled by the setting
    // (15 is the default, so defaults match the reader exactly).
    // Source is monospace, optically ~7% smaller for the same size.
    const size = s.editMode === 'live'
      ? `calc(var(--prose-size) * ${s.fontSize / 15})`
      : `${Math.round(s.fontSize * 0.93 * 10) / 10}px`;
    return EditorView.theme({ '&': { fontSize: size } });
  }
  /** Link helper + suggestions; none at all on a read-only session. The
   *  per-mode setting only decides whether typing opens the popup. */
  function helperExt(s: EffectiveSettings): Extension {
    if (session.readOnly) return [];
    return linkHelper(linkDeps, { activateOnTyping: suggestionsOn(s, s.editMode) });
  }
  function activeLineExt(s: EffectiveSettings): Extension {
    // The active-line band fights Live Preview's line styling (code
    // blocks, quotes); keep it for Source mode only.
    return s.editMode === 'source' ? highlightActiveLine() : [];
  }

  let statsTimer: ReturnType<typeof setTimeout> | null = null;
  function emitStats(): void {
    if (!view || !onstats) return;
    const st = view.state;
    const head = st.selection.main.head;
    const line = st.doc.lineAt(head);
    onstats({
      words: countWords(st.doc.toString()),
      chars: st.doc.length,
      line: line.number,
      col: head - line.from + 1,
    });
  }
  function scheduleStats(u: ViewUpdate): void {
    if (!u.docChanged && !u.selectionSet) return;
    if (statsTimer) clearTimeout(statsTimer);
    statsTimer = setTimeout(emitStats, u.docChanged ? 250 : 60);
  }

  onMount(() => {
    if (!container) return;
    mountEditor();
    return () => destroyEditor();
  });

  onDestroy(() => destroyEditor());

  // Live-apply settings changes to the mounted editor.
  $effect(() => {
    const s = eff;
    // Touch every field so the effect tracks them all.
    void [s.vim, s.lineNumbers, s.relativeLineNumbers, s.lineNumbersInLive, s.lineWrapping, s.editMode, s.tabSize, s.fontSize, s.indentWidth, s.indentWithSpaces];
    void [s.escapeSequences.length, s.mappings.length, s.escapeTimeout, s.vimrc, s.suggestSource, s.suggestLive];
    applyVimConfig(Vim, s);
    if (!view) return;
    view.dispatch({
      effects: [
        vimC.reconfigure(vimExt(s)),
        gutterC.reconfigure(gutterExt(s)),
        wrapC.reconfigure(wrapExt(s)),
        previewC.reconfigure(previewExt(s)),
        tabC.reconfigure(tabExt(s)),
        fontC.reconfigure(fontExt(s)),
        activeLineC.reconfigure(activeLineExt(s)),
        keysC.reconfigure(baseKeys(s)),
        helperC.reconfigure(helperExt(s)),
      ],
    });
  });

  // Paste, drop and vim ask the state, not the session.
  $effect(() => {
    const frozen = !!session.frozen;
    view?.dispatch({ effects: frozenC.reconfigure(EditorState.readOnly.of(frozen)) });
  });

  function mountEditor(): void {
    if (!container || view) return;
    // Only ever mount on a synced session (the view gates on
    // session.synced). The CodeMirror doc MUST start equal to the
    // Y.Text: y-codemirror.next's ySync only forwards *deltas*, so an
    // empty CM doc over a non-empty Y.Text would apply every later
    // remote delta at the wrong offsets.
    const initialDoc = session.ytext.toString();
    registerVimEx();
    applyVimConfig(Vim, eff);
    const s = eff;
    // Order matters: our highest-precedence keymap runs before vim (so
    // Mod-E works even where vim binds Ctrl-E); yUndoExtension() MUST
    // precede yCollab() (its update sets the undo-unit boundary before
    // ySync pushes the change into the Y.Doc).
    const extensions = [
      Prec.highest(keymap.of([
        { key: 'Mod-e', run: () => { onexit?.(); return true; } },
        { key: 'Mod-Shift-e', run: () => { ontogglemode?.(); return true; } },
        { key: 'Mod-Enter', run: () => { onexit?.(); return true; } },
        { key: 'Mod-k', run: (v) => !session.readOnly && insertLink(v, linkDeps) },
        { key: 'Mod-Alt-p', run: () => { ontogglesplit?.(); return true; } },
      ])),
      // The vim leader (normal/visual) is fed to the engine as a private
      // token so a leader that is also a command still reaches maps.
      Prec.highest(EditorView.domEventHandlers({
        keydown: (e, v) => {
          // The panel's editor: Esc in idle Normal (vim off: at once) reads
          // again, unless a vim `/` `:` prompt or a suggestion popup is open
          // (Esc closes those first).
          if (onidleesc && e.key === 'Escape' && !(e.target as HTMLElement | null)?.closest?.('.cm-vim-panel, .cm-panels') && completionStatus(v.state) == null) {
            const c0 = eff.vim ? getCM(v) : null;
            if ((!eff.vim || (c0 && normalIdle(c0))) && escKeys.feed(e, 'editor.normal', { in_panel: true })?.command === 'panel.body.read') {
              e.preventDefault();
              e.stopPropagation();
              onidleesc();
              return true;
            }
          }
          if (!eff.vim) return false;
          const cm = getCM(v);
          if (!cm) return false;
          if (onpane && routePaneKey(e, cm)) return true;
          if (routeJumpKey(e, cm)) return true;
          if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && normalIdle(cm)) {
            // Enter on a link in NORMAL follows it (else vim's Enter).
            const l = linkUnderCursor();
            if (l && onfollow) {
              e.preventDefault();
              onfollow(l, 'current');
              return true;
            }
          }
          // `Space | <key>` (SPEC-KEYMAP §4.2) while the vim leader is not
          // Space (with leader Space, the `<leader>|…` maps do it).
          if (tableArmed) {
            const k = leaderKeyName(e);
            if (!k && e.key !== 'Escape') return false; // a lone modifier
            tableArmed = false;
            clearTimeout(spaceTimer);
            e.preventDefault();
            e.stopPropagation();
            if (k) runTableCommandLazy(v, TABLE_CHORDS[k] ?? null);
            onvimstate?.({ mode: vimMode, pending: null });
            return true;
          }
          if (yArmed) {
            const k = leaderKeyName(e);
            if (!k && e.key !== 'Escape') return false;
            yArmed = false;
            clearTimeout(spaceTimer);
            e.preventDefault();
            e.stopPropagation();
            if (k === 'h' || k === 'b') exHandlers.copyLink?.(k === 'h' ? 'heading' : 'block');
            onvimstate?.({ mode: vimMode, pending: null });
            return true;
          }
          if (eff.leader !== '<Space>' && spaceArmed && !inVisual(cm) && leaderKeyName(e) === 'y') {
            spaceArmed = false;
            yArmed = true;
            clearTimeout(spaceTimer);
            spaceTimer = setTimeout(() => { yArmed = false; onvimstate?.({ mode: vimMode, pending: null }); }, CHORD_TIMEOUT_MS);
            e.preventDefault();
            e.stopPropagation();
            onvimstate?.({ mode: vimMode, pending: 'Space y' });
            return true;
          }
          if (eff.leader !== '<Space>' && spaceArmed && !inVisual(cm) && leaderKeyName(e) === '|' && inTable(v)) {
            spaceArmed = false;
            tableArmed = true;
            clearTimeout(spaceTimer);
            spaceTimer = setTimeout(() => { tableArmed = false; onvimstate?.({ mode: vimMode, pending: null }); }, CHORD_TIMEOUT_MS);
            e.preventDefault();
            e.stopPropagation();
            onvimstate?.({ mode: vimMode, pending: `${eff.leader}|` });
            return true;
          }
          // `Space ;` = lumi's command line while the vim leader is not
          // Space (owner 2026-12-01; with leader Space, `<leader>;` maps it).
          if (eff.leader !== '<Space>') {
            const step = spaceChordStep(spaceArmed, leaderKeyName(e), inVisual(cm));
            if (step !== 'arm' && step !== 'pass') {
              spaceArmed = false;
              clearTimeout(spaceTimer);
              if (step !== 'replay') {
                e.preventDefault();
                e.stopPropagation();
                if (step === 'cmdline') openCmdline();
                else if (step === 'accounts') runShellCommand('account-switch');
                else if (step === 'book') runShellCommand('book-settings');
                else openLeader(e.key);
                return true;
              }
              Vim.handleKey(cm, '<Space>', 'user');
            } else if (step === 'arm' && (normalIdle(cm) || normalIdle(cm, true))) {
              e.preventDefault();
              e.stopPropagation();
              spaceArmed = true;
              spaceTimer = setTimeout(() => {
                if (!spaceArmed) return;
                spaceArmed = false;
                const c = getCM(v);
                if (c) Vim.handleKey(c, '<Space>', 'user');
              }, CHORD_TIMEOUT_MS);
              return true;
            }
          }
          const handled = feedLeader((t) => Vim.handleKey(cm, t, 'user'), cm.state.vim as never, leaderKeyName(e), eff.leader);
          if (!handled) return false;
          e.preventDefault();
          e.stopPropagation();
          onvimstate?.({ mode: vimMode, pending: eff.leader });
          return true;
        },
      })),
      vimC.of(vimExt(s)),
      // The selection layer: vim hides the native ::selection, so
      // without it visual mode would draw nothing.
      drawSelection({ cursorBlinkRate: 1100 }),
      // Blockwise visual (<C-v>) is one range per line.
      EditorState.allowMultipleSelections.of(true),
      yankFlash(),
      remoteFlash(),
      gutterC.of(gutterExt(s)),
      activeLineC.of(activeLineExt(s)),
      wrapC.of(wrapExt(s)),
      tabC.of(tabExt(s)),
      fontC.of(fontExt(s)),
      // No history(): undo is the session's Y.UndoManager (only this
      // user's edits), grouped per vim command / insert session.
      syntaxHighlighting(lumiHighlightStyle),
      // Fold placeholders for vim zc/zo/za (headings, lists, code).
      codeFolding({ placeholderText: '⋯' }),
      keysC.of(baseKeys(s)),
      // Tab / Shift-Tab / Enter inside a table (typing only: vim INSERT,
      // or always without vim) move between cells and re-align.
      tableKeys((v) => !eff.vim || !!(getCM(v)?.state.vim as { insertMode?: boolean } | undefined)?.insertMode),
      ...(session.readOnly ? [] : [tableGridUndo.of((v, redo) => (redo ? yRedo(v) : yUndo(v)))]),
      // Paste / drop a file → upload + `![name](attachments/…)` (ATTACHMENTS.md).
      ...(session.readOnly ? [] : [attachmentUploads({ vaultID: () => session.vaultID, notePath: () => notePath?.() || notes?.().find((n) => n.id === session.noteID)?.path || '', notify: (t) => toasts.push(t, 'warn') })]),
      langC.of(lumiMarkdown(languages)),
      EditorView.updateListener.of((u) => {
        if (htmlWanted || !u.docChanged) return;
        // The edited line, so a tag typed one key at a time counts too.
        u.changes.iterChangedRanges((_fa, _ta, fb, tb) => {
          if (htmlWanted) return;
          const a = u.state.doc.lineAt(fb);
          const b = u.state.doc.lineAt(tb);
          if (hasHTML(u.state.doc.sliceString(a.from, Math.min(b.to, a.from + 8192)))) wantHTML();
        });
      }),
      previewC.of(previewExt(s)),
      ...(panelWindow ? [liveFrontmatter()] : []),
      // Read-only live view (viewer, mirror): Y → editor only; no undo.
      ...(session.readOnly
        ? [readOnlyYSync(session.ytext, session.provider?.awareness ?? null)]
        : [
            // The session ended (the note is gone): the text stays, read-only.
            freezeWhen(() => !!session.frozen),
            frozenC.of(EditorState.readOnly.of(!!session.frozen)),
            yUndoExtension(session.undoManager),
            // yCollab minus its presence and undo: presence is drawn and
            // published by remotePresence (mode-shaped carets), undo is
            // yUndoExtension above.
            ySyncFacet.of(new YSyncConfig(session.ytext, null)),
            ySync,
            // Edits reach the Y.Text as whole surrogate pairs and grapheme
            // clusters, never a lone half (CRDT protocol §15.3).
            pairSafeEdits(),
            remotePresence(session.ytext, presenceAwareness()),
          ]),
      // After remotePresence: peers' carets glide between positions (motion v2).
      remoteCaretGlide((session.provider?.awareness ?? null) as Parameters<typeof remoteCaretGlide>[0]),
      EditorView.updateListener.of(scheduleStats),
      helperC.of(helperExt(s)),
      liveTransclusion.of({
        fill: (box) => fillLiveTransclusion(box),
        open: (raw) => onfollow?.({ href: raw, wiki: true, from: 0, to: 0 }, 'current'),
        copyHeading: (title, embed) => {
          const list = notes?.() ?? [];
          const self = list.find((n) => n.id === session.noteID) ?? { id: session.noteID, path: notePath?.() ?? '' };
          void import('../lib/transclusion/copy-link.ts').then((c) =>
            c.copyHeadingLink({ format: settings.linkFormat, notes: list, note: self.path ? self : null }, title, embed),
          );
        },
      }),
      ...(taskStatuses ? [liveTaskStatuses.of(taskStatuses)] : []),
      wikiCandidates.of((target) => wikiDetail(notes?.() ?? [], target, notePath?.() ?? '').ambiguous?.length ?? 1),
      // Internal link kind icons (SPEC-CORES-TIPOS §8): one memoised resolve + one index lookup.
      linkKindIcon.of((raw, wiki) => {
        const lk = linkKinds;
        if (!lk) {
          loadLinkKinds();
          return null;
        }
        const k = lk.decide(session.vaultID, notes?.() ?? [], notePath?.() ?? '', raw, wiki, lk.linkKindSettings());
        return k ? { ...k, el: () => lk.iconElement(k) } : null;
      }),
      noteLinkHandler.of((href, ev, wiki = false) => {
        // Live Preview Cmd/Ctrl-click (Shift: horizontal split).
        if (onfollow) onfollow({ href, wiki, from: 0, to: 0 }, ev?.shiftKey ? 'hsplit' : 'vsplit');
        else if (!wiki) onopennote?.(href);
      }),
      EditorView.domEventHandlers({
        focus: () => {
          focusExHandlers(exHandlers);
          onfocus?.();
          return false;
        },
      }),
      EditorView.contentAttributes.of({ spellcheck: 'true', autocorrect: 'off', 'aria-label': te.ariaLabel }),
      EditorView.theme(EDITOR_THEME),
    ];

    view = new EditorView({
      state: EditorState.create({ doc: initialDoc, extensions }),
      parent: container,
    });
    bindExHandlers(view, exHandlers);
    if (hasHTML(initialDoc)) wantHTML();
    // After the view (so after y-codemirror's observer): remote deltas
    // are already in the doc when the flash maps them.
    stopRemoteFlash = observeRemoteEdits(session.ytext, view, () => remoteActivity.bump(session.vaultID));
    watchVim();
    emitStats();
    if (initialLine != null) {
      gotoLine(initialLine);
      view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: 'center' }) });
    }
    const ic = initialCaret?.(initialDoc);
    if (ic) placeCaret(ic.pos, ic.mode);
    view.focus();
  }

  // ---- pane navigation ---------------------------------------------------

  /** Ctrl-h/j/k/l and Ctrl-w chords in NORMAL/VISUAL move between
   *  panes; INSERT keeps vim's Ctrl-h (backspace) / Ctrl-j (newline). */
  function routePaneKey(e: KeyboardEvent, cm: NonNullable<ReturnType<typeof getCM>>): boolean {
    const st = cm.state.vim as { insertMode?: boolean; visualMode?: boolean; inputState?: Parameters<typeof vimMidCommand>[0] } | undefined;
    const mode: VimModeName = st?.insertMode ? 'insert' : st?.visualMode ? 'visual' : 'normal';
    const wasPending = paneKeys.pending;
    const r = editorPaneRoute(paneKeys, e, {
      vim: eff.vim,
      mode,
      vimPending: vimMidCommand(st?.inputState),
      ctrlHjkl: settings.paneNav,
      maps: appliedMappings(),
      panel: panel.open,
    });
    if (wasPending !== paneKeys.pending) onpanepending?.(paneKeys.pending);
    if (!r) return false;
    if (r.kind === 'win') {
      if (mode === 'visual') Vim.handleKey(cm, '<Esc>', 'user');
      onwin?.(r.cmd, { link: linkUnderCursor() });
    } else if (r.kind === 'nav') {
      const moved = onpane?.(r.dir) ?? false;
      if (!moved && fallsThroughWithoutTarget(r)) return false;
      // Leaving the window ends visual mode, as in vim.
      if (moved && mode === 'visual') Vim.handleKey(cm, '<Esc>', 'user');
    }
    e.preventDefault();
    e.stopPropagation();
    return true;
  }

  /** `Ctrl-o` / `Ctrl-i` (SPEC-NAVEGACAO §1.4, owner decision 1): vim's
   *  jumplist first; once it has nothing older / newer the key walks the
   *  pane's note history instead. */
  function routeJumpKey(e: KeyboardEvent, cm: NonNullable<ReturnType<typeof getCM>>): boolean {
    if (!e.ctrlKey || e.shiftKey || e.metaKey || e.altKey || (e.key !== 'o' && e.key !== 'i') || !normalIdle(cm)) return false;
    const nav = maybeWorkspace()?.nav;
    if (!nav || jumpsLeft(cm, e.key === 'o' ? -1 : 1)) return false;
    e.preventDefault();
    e.stopPropagation();
    nav.move(e.key === 'o' ? -1 : 1);
    return true;
  }

  function inVisual(cm: NonNullable<ReturnType<typeof getCM>>): boolean {
    return !!(cm.state.vim as { visualMode?: boolean } | undefined)?.visualMode;
  }

  /** Vim NORMAL (or VISUAL) with nothing pending. */
  function normalIdle(cm: NonNullable<ReturnType<typeof getCM>>, visual = false): boolean {
    const st = cm.state.vim as { insertMode?: boolean; visualMode?: boolean; inputState?: Parameters<typeof vimMidCommand>[0] } | undefined;
    return !!st && !st.insertMode && !!st.visualMode === visual && !vimMidCommand(st.inputState);
  }

  /** The link under the main cursor, in document offsets. */
  export function linkUnderCursor(): LinkAt | null {
    if (!view) return null;
    const head = view.state.selection.main.head;
    const line = view.state.doc.lineAt(head);
    const l = linkAt(line.text, head - line.from);
    return l ? { ...l, from: l.from + line.from, to: l.to + line.from } : null;
  }

  // ---- transclusion in Live (SPEC-LFM 1.2 §3.16; lazy chunk) -----------------
  const txHost = getTranscludeHost();
  let txMod: Promise<typeof import('../lib/transclusion/transclude.ts')> | null = null;
  function fillLiveTransclusion(box: HTMLElement): void {
    if (!txHost) return;
    const list = notes?.() ?? [];
    const self = list.find((n) => n.id === session.noteID) ?? null;
    txMod ??= import('../lib/transclusion/transclude.ts');
    void txMod.then((m) => m.transclude(box, txHost, self, { enhance: (el) => void import('../lib/rendered-enhance.ts').then((r) => r.enhanceRendered(el, { canToggle: false })) }))
      .then(() => view?.requestMeasure());
  }
  // Embedded notes changed (feed, another open session): refill in place.
  $effect(() => {
    void txHost?.version;
    untrack(() => {
      view?.dom.querySelectorAll<HTMLElement>('.cm-lp-tx').forEach((b) => fillLiveTransclusion(b));
    });
  });

  const exHandlers: ExHandlers = {
    taskStatus: () => {
      // `gS` on a task line (SPEC-PROJECTS §2.3): the status picker at the marker.
      if (!view || session.readOnly) return false;
      const pos = taskMarkerOnLine(view.state.doc, view.state.selection.main.head);
      if (pos == null) return false;
      const c = view.coordsAtPos(pos);
      void pickStatusAt(view, pos, c?.left ?? 0, (c?.bottom ?? 0) + 4);
      return true;
    },
    copyLink: (kind) => {
      if (!view) return;
      const v = view;
      const list = notes?.() ?? [];
      const self = list.find((n) => n.id === session.noteID) ?? { id: session.noteID, path: notePath?.() ?? '' };
      void import('../lib/transclusion/copy-link.ts').then((c) =>
        c.copyLinkFromView(v, kind, { format: settings.linkFormat, notes: list, note: self.path ? self : null }, session.readOnly),
      );
    },
    links: (arg) => onlinks?.(arg),
    exit: () => onexit?.(),
    quit: () => (onquit ?? onexit)?.(),
    settings: (arg) => onopensettings?.(arg),
    toggleMode: () => ontogglemode?.(),
    link: () => {
      if (view && !session.readOnly) insertLink(view, linkDeps);
    },
    split: () => ontogglesplit?.(),
    explore: () => onexplore?.(),
    follow: () => {
      const l = linkUnderCursor();
      if (l) onfollow?.(l, 'current');
    },
    hover: () => {
      const l = linkUnderCursor();
      if (!l || !view) return;
      const c = view.coordsAtPos(l.from) ?? view.coordsAtPos(view.state.selection.main.head);
      if (c) onhover?.(l, { left: c.left, top: c.top, bottom: c.bottom });
    },
    win: (cmd, arg) => onwin?.(cmd, { link: linkUnderCursor(), arg }),
  };

  /** Put the cursor at the start of a 1-based line (split preview →
   *  editor with "move cursor" on). */
  export function gotoLine(n: number): void {
    if (!view) return;
    const doc = view.state.doc;
    const line = doc.line(Math.min(doc.lines, Math.max(1, Math.round(n))));
    view.dispatch({ selection: { anchor: line.from } });
  }

  /** Put the caret at `pos`; `insert` / `append` enter vim Insert before /
   *  after it, as vim's `i` / `a` would (vim off: `append` is one later). */
  export function placeCaret(pos: number, mode: 'normal' | 'insert' | 'append' = 'normal'): void {
    if (!view) return;
    const len = view.state.doc.length;
    const cm = eff.vim ? getCM(view) : null;
    const at = Math.max(0, Math.min(len, !cm && mode === 'append' ? pos + 1 : pos));
    view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: 'nearest' }) });
    if (cm && mode !== 'normal') Vim.handleKey(cm, mode === 'insert' ? 'i' : 'a', 'user');
  }

  /** Focus the editor (pane navigation, click). */
  export function focus(): void {
    view?.focus();
  }

  // ---- external control (split preview, clickable legend) ----------------

  /** The split preview's keys: the shell feeds them while the preview has the focus. */
  export const previewKeys = new PreviewKeymap();

  /** The mounted CodeMirror view (split preview scroll sync). */
  export function editorView(): EditorView | null {
    return view;
  }

  /**
   * Run a legend action: `vim:<keys>` feeds keys to the vim engine
   * (`<C-r>`, `<Esc>` notation allowed), `ex:<cmd>` runs an ex command.
   * Returns false when it could not run (vim off, not mounted).
   */
  export function run(action: string): boolean {
    if (!view) return false;
    view.focus();
    if (action === 'copylink:heading' || action === 'copylink:block') {
      exHandlers.copyLink?.(action === 'copylink:block' ? 'block' : 'heading');
      return true;
    }
    const cm = eff.vim ? getCM(view) : null;
    if (action.startsWith('ex:')) {
      if (!cm) return false;
      Vim.handleEx(cm as never, action.slice(3));
      emitVim();
      return true;
    }
    if (action.startsWith('vim:')) {
      if (!cm) return false;
      for (const k of action.slice(4).match(/<[^>]+>|./g) ?? []) Vim.handleKey(cm, k, 'user');
      emitVim();
      return true;
    }
    return false;
  }

  // ---- link helper + vim state -------------------------------------------

  const linkDeps: LinkHelperDeps = {
    notes: () => notes?.() ?? [],
    fromPath: () => notePath?.() ?? '',
    selfID: () => session.noteID,
    linkFormat: () => settings.linkFormat,
    vaultID: () => session.vaultID,
    // Book-wide suggestions (SPEC-PARTE2 §13); providers load lazily.
    suggest: {
      vaultID: () => session.vaultID,
      notes: () => notes?.() ?? [],
      selfID: () => session.noteID,
      notePath: () => notePath?.() ?? '',
      linkFormat: () => settings.linkFormat,
      languages: () => languages,
      providers: () => suggestProviders(eff),
    },
    /** Typed keys are text: vim INSERT, or vim off. */
    typing: (v: EditorView) => {
      if (!eff.vim) return true;
      const st = getCM(v)?.state.vim as { insertMode?: boolean } | undefined;
      return !st || !!st.insertMode;
    },
    /** Leave visual/normal so typing filters the picker. */
    ensureInsert: (v: EditorView, pos: number) => {
      const cm = eff.vim ? getCM(v) : null;
      const st = cm?.state.vim;
      if (!cm || !st || st.insertMode) return;
      if (st.visualMode) Vim.handleKey(cm, '<Esc>', 'user');
      v.dispatch({ selection: { anchor: pos } });
      Vim.handleKey(cm, 'i', 'user');
    },
  };

  let vimMode = 'normal';
  let vimSub: string | null = null;
  function emitVim(): void {
    const cm = view ? getCM(view) : null;
    const st = cm?.state.vim as { status?: string; insertMode?: boolean } | undefined;
    const pending = st && !st.insertMode && st.status ? st.status : null;
    onvimstate?.({ mode: vimMode, pending, sub: vimSub });
  }
  /** The session's awareness (null when read-only: no presence sent). */
  function presenceAwareness(): PresenceAwareness | null {
    return (session.provider?.awareness ?? null) as PresenceAwareness | null;
  }

  function watchVim(): void {
    if (!view) return;
    const cm = getCM(view);
    if (!cm) {
      // Peers draw a thin line for an editor without vim.
      publishPresenceMode(presenceAwareness(), 'none');
      onvimstate?.({ mode: 'plain', pending: null });
      return;
    }
    vimMode = cm.state.vim?.insertMode ? 'insert' : 'normal';
    publishPresenceMode(presenceAwareness(), localPeerMode(true, vimMode));
    if (!onvimstate) {
      cm.on('vim-mode-change', (e: { mode: string }) => publishPresenceMode(presenceAwareness(), localPeerMode(true, e.mode)));
      return;
    }
    cm.on('vim-mode-change', (e: { mode: string; subMode?: string }) => {
      vimMode = e.mode;
      vimSub = e.mode === 'visual' ? (e.subMode ?? null) : null;
      publishPresenceMode(presenceAwareness(), localPeerMode(true, e.mode));
      emitVim();
    });
    cm.on('vim-keypress', emitVim);
    cm.on('vim-command-done', emitVim);
    emitVim();
  }

  // Re-wire when vim is toggled on a mounted editor.
  $effect(() => {
    void eff.vim;
    if (view) untrack(() => watchVim());
  });

  let stopRemoteFlash: (() => void) | null = null;

  function destroyEditor(): void {
    releaseExHandlers(exHandlers);
    stopRemoteFlash?.();
    stopRemoteFlash = null;
    if (statsTimer) {
      clearTimeout(statsTimer);
      statsTimer = null;
    }
    if (view) {
      try { view.destroy(); } catch {}
      view = null;
      releaseSuggest();
    }
  }
</script>

<div
  class="note-editor-host"
  class:readable={settings.readableWidth}
  data-testid="note-editor"
  data-readonly={session.readOnly || session.frozen ? 'true' : undefined}
  data-mode={settings.editMode}
  data-prose={settings.proseFont}
  bind:this={container}
></div>

<style>
  .note-editor-host {
    flex: 1;
    min-height: 0;
    height: 100%;
    display: flex;
    width: 100%;
    /* Shared with the editor theme (NoteEditor EDITOR_THEME). */
    --editor-selection: color-mix(in srgb, var(--color-primary) 30%, transparent);
    --editor-selection-blur: color-mix(in srgb, var(--color-text) 14%, transparent);
    --editor-pad-x: clamp(16px, 4vw, 40px);
    --editor-pad-top: clamp(20px, 5vh, 56px);
  }
  /* Live Preview: the reader's typeface, size, leading and measure. */
  .note-editor-host[data-mode='live'] {
    --editor-leading: var(--prose-leading);
    --ed-heading: var(--md-heading);
  }
  .note-editor-host[data-mode='live'].readable { --editor-measure: calc(var(--md-measure) + 2px); }
  /* Source: monospace, markers dimmed, headings tinted and gently sized. */
  .note-editor-host[data-mode='source'] {
    --editor-font: var(--font-mono);
    --editor-leading: 1.7;
    --ed-heading: var(--color-primary);
    --ed-h1: 1.32em;
    --ed-h2: 1.2em;
    --ed-h3: 1.1em;
    --ed-h4: 1.04em;
  }
  .note-editor-host[data-mode='source'].readable { --editor-measure: 76ch; }
  :global(.note-editor-host .cm-editor) {
    flex: 1;
    outline: none;
    min-width: 0;
  }
</style>
