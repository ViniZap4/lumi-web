<script lang="ts">
  // The side panel's note body, editable in place (SPEC-NAVEGACAO §4: "the
  // issue note is the same live session as a pane's, so nothing is saved
  // twice"). Reading shows the rendered markdown; `i` or a click opens a
  // plain text area over the SAME pooled session (lib/editor-boot.ts: one
  // session per note, shared with any pane that holds it). Every input is
  // the smallest ranged edit against the replica text, below the
  // frontmatter, in one transaction (CRDT protocol §3.2). Remote edits
  // flow back into the area, keeping the caret. Esc returns to reading.
  import { onDestroy, tick, untrack } from 'svelte';
  import * as Y from 'yjs';
  import { acquireEditorSession, editorPool } from '../lib/editor-boot.ts';
  import type { EditorSession } from '../lib/editor-session.svelte.ts';
  import { diffRange } from '../lib/text-diff.ts';
  import { renderMarkdown } from '../lib/markdown.ts';
  import { panel } from '../lib/panel.svelte.ts';
  import { toasts } from '../lib/toasts.svelte.ts';
  import { motionAllowed } from '../lib/motion.ts';
  import ta from '../lib/i18n/catalog/navapp.ts';
  import type { BodyEditorProps } from '../lib/note-views.ts';

  const { vaultID, noteID, body, readOnly, onlink, reading, onleave, onediting }: BodyEditorProps = $props();

  const ORIGIN = 'lumi:panel-body';
  let session = $state.raw<EditorSession | null>(null);
  let editing = $state(false);
  let area = $state<HTMLTextAreaElement | null>(null);
  /** What the area shows (the text under the frontmatter). */
  let value = $state('');
  /** The last text shown while reading after an edit (until REST catches up). */
  let latest = $state<string | null>(null);
  let off: (() => void) | null = null;

  /** Where the body starts: after the frontmatter block, if any. */
  function bodyStart(text: string): number {
    const m = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
    return m ? m[0].length : 0;
  }
  const html = $derived(renderMarkdown((latest ?? body).replace(/^\s*#\s[^\n]*\n+/, '')));

  async function start(): Promise<void> {
    if (editing) return;
    if (readOnly) return void toasts.push(ta.body.readOnly, 'warn');
    const got = await acquireEditorSession(vaultID, noteID);
    if (typeof got === 'string') return void toasts.push(got, 'warn');
    session = got;
    got.undoManager.addTrackedOrigin(ORIGIN);
    const h = (ev: Y.YTextEvent, tr: Y.Transaction) => {
      if (tr.origin !== ORIGIN) pull(ev);
    };
    got.ytext.observe(h);
    off = () => got.ytext.unobserve(h);
    value = got.ytext.toString().slice(bodyStart(got.ytext.toString()));
    editing = true;
    onediting?.(true);
    await tick();
    area?.focus();
    area?.setSelectionRange(value.length, value.length);
  }

  /** A remote edit: show it, the caret keeps its place. */
  function pull(_ev: Y.YTextEvent): void {
    const s = session;
    if (!s || !area) return;
    const t = s.ytext.toString();
    const next = t.slice(bodyStart(t));
    if (next === area.value) return;
    const e = diffRange(area.value, next);
    let caret = area.selectionStart;
    if (e) caret = caret >= e.to ? caret + e.insert.length - (e.to - e.from) : caret > e.from ? e.from + e.insert.length : caret;
    value = next;
    void tick().then(() => area?.setSelectionRange(caret, caret));
  }

  function input(): void {
    const s = session;
    if (!s || !area || !s.editable || s.stopped || s.lineageConflict) return;
    const t = s.ytext.toString();
    const at = bodyStart(t);
    const e = diffRange(t.slice(at), area.value, at);
    if (!e) return;
    s.ytext.doc!.transact(() => {
      if (e.to > e.from) s.ytext.delete(e.from, e.to - e.from);
      if (e.insert) s.ytext.insert(e.from, e.insert);
    }, ORIGIN);
    value = area.value;
  }

  function leave(): void {
    const s = session;
    if (!s) return;
    const t = s.ytext.toString();
    latest = t.slice(bodyStart(t));
    off?.();
    off = null;
    editing = false;
    session = null;
    editorPool.release(s, { defer: true });
    const root = area?.closest<HTMLElement>('[data-testid="issue2-view"]');
    area = null;
    onediting?.(false);
    onleave?.();
    void tick().then(() => root?.focus({ preventScroll: true }));
  }

  function onkey(e: KeyboardEvent): void {
    // The area's keys are its own; Esc hands the keyboard back to the panel.
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      leave();
    }
  }

  function bodyClick(e: MouseEvent): void {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href]');
    if (a) {
      e.preventDefault();
      onlink?.(a.getAttribute('href') ?? '', e);
      return;
    }
    if (!readOnly && window.getSelection()?.isCollapsed !== false) void start();
  }

  // `i` / the header's "Nota" button (SidePanel → panel.bodyEdit).
  let seen = untrack(() => panel.bodyEdit);
  $effect(() => {
    const n = panel.bodyEdit;
    if (n !== seen) {
      seen = n;
      untrack(() => void start());
    }
  });

  onDestroy(() => {
    off?.();
    if (session) editorPool.release(session, { defer: true });
  });
</script>

{#if editing}
  <div class="pbe" data-testid="panel-body-editor">
    <textarea
      bind:this={area}
      class="pbe-area"
      {value}
      oninput={input}
      onkeydown={onkey}
      spellcheck="true"
      aria-label={ta.body.label}
      readonly={!session?.editable}
    ></textarea>
    <p class="pbe-hint" role="status">{session?.editable ? ta.body.hint : ta.body.connecting}</p>
  </div>
{:else if reading}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="pbe-read" ondblclick={(e) => { if (!readOnly && !(e.target as HTMLElement).closest('a, input, button, .md-task')) void start(); }} data-testid="panel-body">{@render reading()}</div>
{:else}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="ip-body rendered lumi-prose pbe-view" class:calm={motionAllowed()} onclick={bodyClick} title={readOnly ? undefined : ta.body.edit} data-testid="panel-body">
    {#if (latest ?? body).trim()}{@html html}{:else}<p class="pbe-empty">{ta.body.empty}</p>{/if}
  </div>
{/if}

<style>
  .pbe { display: flex; flex-direction: column; gap: 4px; }
  .pbe-area {
    width: 100%;
    box-sizing: border-box;
    min-height: 14em;
    resize: vertical;
    border: 1px solid color-mix(in oklch, var(--accent) 45%, var(--hairline));
    border-radius: var(--radius);
    background: var(--surface-0);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    line-height: 1.55;
    padding: 8px 10px;
    outline: none;
  }
  .pbe-area:focus-visible { box-shadow: var(--focus-ring); }
  .pbe-hint { margin: 0; font-size: var(--text-xs); color: var(--ink-3); }
  .pbe-view { cursor: text; outline: none; }
  .pbe-empty { color: var(--ink-3); font-size: var(--text-sm); }
</style>
