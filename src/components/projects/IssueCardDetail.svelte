<script lang="ts">
  // The card detail panel of a PROJECT board (projects v2 §2): the card is
  // an issue note, so the panel edits the issue — its properties through
  // `issue.set` (one op per field, Desfazer) — and shows its body.
  // Opened with a click or `md` on the card; ⏎ / O opens the note here
  // (the card morphs into its header), o beside; j/k/e the fields (e
  // edits, ⏎ commits); Esc closes. Lazy chunk.
  import { onMount, tick } from 'svelte';
  import { usePaneNotes } from '../../lib/pane-notes.ts';
  import { renderMarkdown } from '../../lib/markdown.ts';
  import { notes } from '../../lib/notes.svelte.ts';
  import { taskStatuses } from '../../lib/task-statuses.svelte.ts';
  import type { Issue } from '../../lib/projects/api.ts';
  import { issueKey } from '../../lib/projects/board-issues.ts';
  import IssueProps from './IssueProps.svelte';
  import tp from '../../lib/i18n/catalog/projects.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  // A cross-book pane's views resolve in that pane's book (SPEC-PARTE2 §3.1).
  const paneNotes = usePaneNotes();

  interface Props {
    vaultID: string;
    issue: Issue;
    lane: string;
    readOnly?: boolean;
    onopen: (split: boolean, from: HTMLElement | null) => void;
    onclose: () => void;
    onlink?: (href: string, e: MouseEvent) => void;
  }
  const { vaultID, issue, lane, readOnly = false, onopen, onclose, onlink }: Props = $props();
  const noteID = $derived(paneNotes().find((n) => n.path === issue.path)?.id ?? '');
  let fm = $state<Record<string, unknown>>({});
  let body = $state('');
  let root = $state<HTMLElement | null>(null);
  let titleEl = $state<HTMLElement | null>(null);
  let propsRef = $state<{ key(e: KeyboardEvent, n?: number): boolean; isEditing(): boolean } | null>(null);
  // A cross-book board's issue renders with its book's statuses (§3.1).
  const html = $derived(renderMarkdown(body.replace(/^\s*#\s[^\n]*\n+/, ''), vaultID !== notes.vaultID ? { taskStatuses: taskStatuses.forRender(vaultID) } : {}));
  const key = $derived(issueKey(issue));

  onMount(() => void tick().then(() => root?.focus({ preventScroll: true })));

  function onkey(e: KeyboardEvent): void {
    // Space stays the leader (Space P i, Space d c …) from the panel too.
    if (e.key === ' ' && !(e.target as HTMLElement).closest('input, select, textarea')) return;
    e.stopPropagation();
    if (propsRef?.isEditing()) return;
    if (e.key === 'Escape' || (e.key === 'q' && !e.metaKey && !e.ctrlKey)) {
      e.preventDefault();
      return onclose();
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'o') {
      e.preventDefault();
      return onopen(true, null);
    }
    if (e.key === 'O' || (e.key === 'Enter' && (e.shiftKey || e.target === root))) {
      e.preventDefault();
      return onopen(false, titleEl);
    }
    if (propsRef?.key(e)) e.preventDefault();
  }
  function bodyClick(e: MouseEvent): void {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href]');
    if (!a || !onlink) return;
    e.preventDefault();
    onlink(a.getAttribute('href') ?? '', e);
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="icd" data-space-leader bind:this={root} role="dialog" aria-label={fmt(tp.issue.aria, { key: key ?? '' })} tabindex="-1" onkeydown={onkey} data-testid="issue-card-detail">
  <header class="icd-head">
    {#if key}<span class="icd-key">{key}</span>{/if}
    <span class="icd-lane">{lane}</span>
    <span class="icd-spacer"></span>
    <button type="button" class="ui-btn ghost sm" onclick={() => onopen(true, null)} title={tp.issue.besideKey}>{tp.issue.beside}</button>
    <button type="button" class="ui-btn sm" onclick={() => onopen(false, titleEl)} title={tp.issue.openNoteKey}>{tp.issue.openNote}</button>
    <button type="button" class="ui-btn ghost sm icon" onclick={onclose} aria-label={tp.issue.close} title={tp.issue.closeKey}>✕</button>
  </header>
  <h3 class="icd-title" bind:this={titleEl} data-morph="1">{String(fm.title ?? issue.title)}</h3>
  {#if noteID}
    <IssueProps bind:this={propsRef} {vaultID} {noteID} notePath={issue.path} {readOnly} bind:fm bind:body compact />
  {/if}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="icd-body rendered lumi-prose compact" onclick={bodyClick}>{@html html}</div>
  <p class="icd-keys">{tp.issue.keys}</p>
</div>

<style>
  .icd {
    position: absolute; top: 37px; right: 0; bottom: 0; width: min(420px, 100%); z-index: 30;
    display: flex; flex-direction: column; gap: 12px; padding: 12px 16px 16px; box-sizing: border-box;
    overflow-y: auto; overscroll-behavior: contain;
    background: var(--surface-1, var(--color-background)); border-left: 1px solid var(--hairline); box-shadow: var(--shadow-pop);
    outline: none; color: var(--color-text);
    animation: icd-in var(--spring-gentle-ms) var(--spring-gentle) both;
  }
  @keyframes icd-in { from { transform: translateX(24px); opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .icd { animation: none; } }
  .icd-head { display: flex; align-items: center; gap: 6px; }
  .icd-key { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--accent-ink, var(--accent)); background: var(--accent-wash); border-radius: 5px; padding: 1px 6px; }
  .icd-lane { font-size: var(--text-xs); color: var(--ink-3); text-transform: uppercase; letter-spacing: 0.06em; }
  .icd-spacer { flex: 1; }
  .icd-title { margin: 0; font-size: var(--text-lg); font-weight: 680; line-height: 1.2; }
  .icd-body { font-size: var(--text-sm); }
  .icd-keys { margin: auto 0 0; font-size: var(--text-xs); color: var(--ink-3); }
</style>
