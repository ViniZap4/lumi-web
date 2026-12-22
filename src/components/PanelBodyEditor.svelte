<script lang="ts">
  // The side panel's note body (SPEC-QUADRO-VIVO §11 "Reading first"): it
  // opens in Reading (the panel's interactive render, `reading`), with no
  // editor mounted. `e` / `Enter` / `i` / `a` on the body row, the pencil
  // or a double click mount the note's live editor (NoteEditor, lazy: the
  // CodeMirror chunk loads on the first entry) over the pooled session
  // (lib/editor-boot.ts: one session per note, shared with any pane), in
  // Live, showing only the editable window (the frontmatter hidden, the
  // comments section hidden by Live). Edits land as typed (ranged ops, own
  // undo). `Esc` in idle Normal unmounts it: back to Reading, the caret
  // kept for the next entry while the panel stays on this note.
  import { onDestroy, untrack, type Component } from 'svelte';
  import { acquireEditorSession, bindingOf, editorPool, sessionOver } from '../lib/editor-boot.ts';
  import type { EditorSession } from '../lib/editor-session.svelte.ts';
  import { bodyStart } from '../lib/frontmatter-range.ts';
  import { entryCaret, spotOffset } from '../lib/panel-body.ts';
  import { clickSpot } from '../lib/panel-click.ts';
  import { editorSettings } from '../lib/editor-settings.svelte.ts';
  import { panel } from '../lib/panel.svelte.ts';
  import { paneLetter, toBody } from '../lib/panel-window.ts';
  import { spatialMove } from '../lib/nav/nav-keys.ts';
  import { refuseShake } from '../lib/motion.ts';
  import { maybeWorkspace } from '../views/vault/context.ts';
  import type { PaneDir, WinCmd } from '../lib/pane-nav.ts';
  import { toasts } from '../lib/toasts.svelte.ts';
  import ta from '../lib/i18n/catalog/navapp.ts';
  import type { BodyEditorProps } from '../lib/note-views.ts';

  const { vaultID, noteID, body, readOnly, reading, onleave, onediting, title = null, onfollow, notes, notePath }: BodyEditorProps = $props();

  type Mode = 'normal' | 'insert' | 'append';
  type EditorRef = { editorView(): import('@codemirror/view').EditorView | null; focus(): void };
  let Editor = $state<Component<any> | null>(null);
  let session = $state.raw<EditorSession | null>(null);
  let editing = $state(false);
  let ref = $state<any>(null);
  let entering = false;
  let alive = true;
  let entry: { mode: Mode; at: ((text: string, from: number) => number | null) | null } = { mode: 'normal', at: null };
  /** The caret at the last leave, from the window's start (in memory, per note). */
  const kept = new Map<string, number>();
  const keyOf = () => `${vaultID}/${noteID}`;

  /** The caret for this entry (read at mount, on the synced text). */
  function caretFor(text: string): { pos: number; mode: Mode } {
    const from = bodyStart(text);
    const at = entry.at?.(text, from);
    if (at != null) return { pos: at, mode: 'normal' };
    const vim = editorSettings.value.vim;
    const k = kept.get(keyOf());
    if (k != null) return { pos: Math.min(text.length, from + k), mode: vim ? entry.mode : 'normal' };
    // The default landing is the first paragraph's last character: Normal
    // sits on it; Insert (i or a) and a modeless editor write after it.
    return { pos: from + entryCaret(text.slice(from), title), mode: vim && entry.mode === 'normal' ? 'normal' : 'append' };
  }

  /** Mount the editor: `mode` for the keys, `at` for a double click. */
  export async function enter(mode: Mode = 'normal', at: typeof entry.at = null): Promise<void> {
    if (editing || entering) return;
    if (readOnly) return void toasts.push(ta.body.readOnly, 'warn');
    entry = { mode, at };
    const v0 = vaultID;
    const n0 = noteID;
    entering = true;
    let got: EditorSession | string;
    try {
      const [s, mod] = await Promise.all([acquireEditorSession(v0, n0), Editor ? null : import('./NoteEditor.svelte')]);
      got = s;
      if (mod && alive) Editor = mod.default as Component<any>;
    } finally {
      entering = false;
    }
    if (typeof got === 'string') return void (alive && toasts.push(got, 'warn'));
    // Unmounted, or another note, while the session or the chunk loaded:
    // never keep the pooled session (its socket) or mount the old note.
    if (!alive || vaultID !== v0 || noteID !== n0 || editing) return void editorPool.release(got, { defer: true });
    session = got;
    editing = true;
    onediting?.(true);
  }

  /** Esc in idle Normal: unmount, keep the caret, hand the keyboard back. */
  export function leave(): void {
    const s = session;
    if (!s) return;
    const v = (ref as EditorRef | null)?.editorView();
    const text = s.ytext.toString();
    if (v) kept.set(keyOf(), Math.max(0, v.state.selection.main.head - bodyStart(text)));
    editing = false;
    session = null;
    ref = null;
    editorPool.release(s, { defer: true });
    onediting?.(false);
    // Reading shows what was just typed, before the REST read catches up.
    // Never the text of a session that is over: another account's, or one
    // whose copy was set aside.
    if (!sessionOver(s)) onleave?.(text.slice(bodyStart(text)));
  }

  // The session is over (as in NotePane): stopped for good, its sign-in
  // ended, or the book is another account's now. Let go and join again.
  $effect(() => {
    const s = session;
    if (!s || !sessionOver(s)) return;
    untrack(() => {
      leave();
      if (bindingOf(s.vaultID)) void enter();
    });
  });

  function ondblclick(e: MouseEvent): void {
    if (readOnly || (e.target as HTMLElement).closest('a, input, button, summary, .md-task')) return;
    e.preventDefault();
    window.getSelection()?.removeAllRanges();
    const spot = clickSpot(e, body, e.currentTarget as HTMLElement);
    void enter('normal', spot ? (text, from) => from + spotOffset(text.slice(from), spot) : null);
  }

  // `e` / `i` / `a` / the header's pencil (SidePanel → panel.editBody).
  let seen = untrack(() => panel.bodyEdit);
  $effect(() => {
    const n = panel.bodyEdit;
    if (n !== seen) {
      seen = n;
      untrack(() => void enter(panel.bodyMode));
    }
  });

  // Another note in the panel: its caret memory starts over.
  $effect(() => {
    void noteID;
    untrack(() => {
      if (editing) leave();
      kept.clear();
    });
  });

  onDestroy(() => {
    alive = false;
    if (session) editorPool.release(session, { defer: true });
    session = null;
  });

  const settings = $derived({ ...editorSettings.value, editMode: 'live' as const });

  // SPEC-NAVEGACAO-PROJETOS §3.2 (amends SPEC-QUADRO-VIVO §11): `Ctrl-w
  // h/j/k/l` (and `Ctrl-hjkl` with pane keys on) leave the panel's editor
  // spatially: to the body when it lies that way, else the neighbour pane;
  // full screen refuses `h` / `l`. `Ctrl-w z` / `Ctrl-w P` keep their meaning.
  const ws = maybeWorkspace();
  let host = $state<HTMLElement | null>(null);
  function onpane(dir: PaneDir): boolean {
    if (dir === 'w' || dir === 'p') {
      panel.focused = false;
      return ws?.panes.navigate(dir) ?? false;
    }
    const r = spatialMove(dir, 'editor.normal', { in_panel: true, dock: panel.side, zoom: panel.zoomed });
    if (r?.command === 'panel.focus') return toBody(), true;
    if (r?.command === 'refuse') return refuseShake(host), true;
    const d = r?.command === 'pane.focus' ? paneLetter(r.args?.dir) : null;
    if (!d || !ws?.panes.navigate(d)) return true;
    panel.focused = false;
    return true;
  }
  function onwin(cmd: WinCmd): void {
    if (cmd === 'zoom') panel.setZoom(!panel.zoomed);
    else if (cmd === 'panel') panel.close();
  }
</script>

{#if editing && session && Editor}
  {#if session.editable || session.frozen}
    <div class="pbe" data-testid="panel-body-editor" bind:this={host}>
      <Editor
        bind:this={ref}
        {session}
        {settings}
        panelWindow
        initialCaret={caretFor}
        onidleesc={leave}
        onexit={leave}
        {onpane}
        {onwin}
        notes={notes}
        notePath={notePath}
        onfollow={onfollow ? (l: { href: string; wiki?: boolean }, where: 'current' | 'vsplit' | 'hsplit') => onfollow(l.href, where, l.wiki) : undefined}
      />
    </div>
  {:else}
    <p class="pbe-hint" role="status">{ta.body.connecting}</p>
    <div class="pbe-read">{@render reading()}</div>
  {/if}
{:else}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="pbe-read" {ondblclick} data-testid="panel-body" data-reading="true">{@render reading()}</div>
{/if}

<style>
  /* The editor at the panel's scale (the reading view's 14 px, modest
     headings): no pane padding, no 40vh tail, its own height. */
  .pbe { display: flex; min-height: 6em; }
  .pbe :global(.note-editor-host) {
    height: auto;
    --editor-pad-x: 0px;
    --editor-pad-top: 0px;
    --editor-measure: none;
    --prose-size: 14px;
  }
  :global(.side-panel.zoomed) .pbe :global(.note-editor-host) { --prose-size: 15px; }
  .pbe :global(.cm-editor) { background: transparent; }
  .pbe :global(.cm-content) { padding-bottom: 12px; }
  .pbe :global(.cm-line.cm-lp-h1), .pbe :global(.cm-line.cm-lp-h2) { font-size: 1.14em; padding-top: 0.6em; letter-spacing: -0.006em; }
  .pbe :global(.cm-line.cm-lp-h3), .pbe :global(.cm-line.cm-lp-h4), .pbe :global(.cm-line.cm-lp-h5), .pbe :global(.cm-line.cm-lp-h6) { font-size: 1.02em; padding-top: 0.5em; }
  .pbe-hint { margin: 0 0 6px; font-size: var(--text-xs); color: var(--ink-3); }
</style>
