<script lang="ts">
  // The side panel's note body, edited in place (SPEC-QUADRO-VIVO §11,
  // LUMI-291/245): `e` / `i`, the pencil or a double-click turn the body
  // (its trailing comment callouts and their heading excluded) into a text
  // area for people who can write. The text is a draft: `⌘⏎` / `Ctrl-⏎`
  // saves it as ONE minimal ranged edit of the changed span on the pooled
  // live session (lib/editor-boot.ts: one session per note, shared with any
  // pane that holds it), in one transaction (CRDT protocol §3.2), never a
  // replace-all; `Esc` cancels. Reading shows the panel's interactive view.
  import { onDestroy, tick, untrack } from 'svelte';
  import * as Y from 'yjs';
  import { acquireEditorSession, editorPool } from '../lib/editor-boot.ts';
  import type { EditorSession } from '../lib/editor-session.svelte.ts';
  import { diffRange } from '../lib/text-diff.ts';
  import { renderMarkdown } from '../lib/markdown.ts';
  import { bodyEditEnd } from '../lib/panel-body.ts';
  import { taskStatuses } from '../lib/task-statuses.svelte.ts';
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
  /** The draft (the editable span of the body). */
  let value = $state('');
  /** The span as it was when the editor opened (the save diffs against it). */
  let orig = '';
  /** The last text shown while reading after a save (until REST catches up). */
  let latest = $state<string | null>(null);
  let off: (() => void) | null = null;

  /** Where the body starts: after the frontmatter block, if any. */
  function bodyStart(text: string): number {
    const m = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
    return m ? m[0].length : 0;
  }
  /** The editable span of the live text: [from, to). */
  function span(text: string): { from: number; to: number } {
    const from = bodyStart(text);
    return { from, to: from + bodyEditEnd(text.slice(from), taskStatuses.heading(vaultID)) };
  }
  const html = $derived(renderMarkdown((latest ?? body).replace(/^\s*#\s[^\n]*\n+/, '')));

  async function start(): Promise<void> {
    if (editing) return;
    if (readOnly) return void toasts.push(ta.body.readOnly, 'warn');
    const got = await acquireEditorSession(vaultID, noteID);
    if (typeof got === 'string') return void toasts.push(got, 'warn');
    session = got;
    got.undoManager.addTrackedOrigin(ORIGIN);
    // The text may still be arriving (first sync) or change remotely: while
    // the draft is untouched it follows the live span.
    const h = (_ev: Y.YTextEvent, tr: Y.Transaction) => {
      if (tr.origin === ORIGIN || value !== orig) return;
      const t2 = got.ytext.toString();
      const r2 = span(t2);
      orig = t2.slice(r2.from, r2.to);
      value = orig;
      void tick().then(fit);
    };
    got.ytext.observe(h);
    off = () => got.ytext.unobserve(h);
    const t = got.ytext.toString();
    const r = span(t);
    orig = t.slice(r.from, r.to);
    value = orig;
    editing = true;
    onediting?.(true);
    await tick();
    fit();
    area?.focus();
    area?.setSelectionRange(0, 0);
  }

  /** `⌘⏎`: the draft lands as one minimal ranged edit. */
  function save(): void {
    const s = session;
    if (!s || !area) return;
    if (!s.editable || s.stopped || s.lineageConflict) return void toasts.push(ta.body.connecting, 'warn');
    const t = s.ytext.toString();
    const r = span(t);
    const cur = t.slice(r.from, r.to);
    // The user's change is the diff against the text they started from; a
    // remote edit meanwhile falls back to the diff against the live span.
    const e = cur === orig ? diffRange(orig, area.value, r.from) : diffRange(cur, area.value, r.from);
    if (e) {
      s.ytext.doc!.transact(() => {
        if (e.to > e.from) s.ytext.delete(e.from, e.to - e.from);
        if (e.insert) s.ytext.insert(e.from, e.insert);
      }, ORIGIN);
    }
    const after = s.ytext.toString();
    latest = after.slice(bodyStart(after));
    leave();
  }

  function leave(): void {
    const s = session;
    if (!s) return;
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

  function fit(): void {
    if (!area) return;
    area.style.height = 'auto';
    area.style.height = `${Math.min(area.scrollHeight + 2, Math.round(window.innerHeight * 0.7))}px`;
  }

  function onkey(e: KeyboardEvent): void {
    // The area's keys are its own; ⌘⏎ saves, Esc cancels.
    e.stopPropagation();
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.altKey) {
      e.preventDefault();
      save();
    } else if (e.key === 'Escape') {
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

  // `e` / `i` / the header's pencil (SidePanel → panel.bodyEdit).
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
      bind:value
      class="pbe-area"
      oninput={fit}
      onkeydown={onkey}
      spellcheck="true"
      aria-label={ta.body.label}
      readonly={!session?.editable}
    ></textarea>
    <div class="pbe-bar">
      <p class="pbe-hint" role="status">{session?.editable ? ta.body.hint : ta.body.connecting}</p>
      <button type="button" class="pbe-btn" onclick={leave} data-testid="panel-body-cancel">{ta.body.cancel}</button>
      <button type="button" class="pbe-btn save" onclick={save} disabled={!session?.editable} data-testid="panel-body-save">{ta.body.save}</button>
    </div>
  </div>
{:else if reading}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="pbe-read" ondblclick={(e) => { if (!readOnly && !(e.target as HTMLElement).closest('a, input, button, summary, .md-task')) void start(); }} data-testid="panel-body">{@render reading()}</div>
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
    min-height: 10em;
    resize: vertical;
    border: 0;
    border-radius: var(--radius);
    background: color-mix(in oklch, var(--surface-0) 70%, transparent);
    color: var(--color-text);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    line-height: 1.55;
    padding: 8px 10px;
    outline: none;
  }
  .pbe-area:focus-visible { box-shadow: var(--focus-ring); }
  .pbe-bar { display: flex; align-items: center; gap: 14px; }
  .pbe-hint { margin: 0 auto 0 0; font-size: var(--text-xs); color: var(--ink-3); }
  .pbe-btn { all: unset; cursor: pointer; font-size: var(--text-sm); color: var(--ink-3); }
  .pbe-btn:hover, .pbe-btn:focus-visible { color: var(--ink-1); }
  .pbe-btn.save { color: var(--accent); font-weight: 600; }
  .pbe-btn:disabled { opacity: 0.5; cursor: default; }
  .pbe-view { cursor: text; outline: none; }
  .pbe-empty { color: var(--ink-3); font-size: var(--text-sm); }
</style>
