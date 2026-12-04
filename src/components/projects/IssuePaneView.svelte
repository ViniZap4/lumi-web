<script lang="ts">
  // The issue note view (projects v2 §2: "cada issue pode ser uma nota"):
  // the issue's fields as a properties header (status, responsável,
  // estimativa, prioridade, prazo, início, alvo, rótulos, épico, marco;
  // sprint and lane from its card), then the body. Every field edit is
  // ONE `issue.set` (one changeset, "Desfazer" in the toast); a status
  // edit also moves the card on its board (SPEC-PROJECTS §3.1).
  //
  // Keys: j/k field · e / ⏎ edit (⏎ commits, Esc cancels) · gp the
  // project · i the markdown (Nota) · the body's links as usual.
  import { onMount, tick } from 'svelte';
  import type { NoteViewProps } from '../../lib/note-views.ts';
  import { usePaneNotes } from '../../lib/pane-notes.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { renderMarkdown } from '../../lib/markdown.ts';
  import { legendWhileFocused } from '../../lib/view-legend.svelte.ts';
  import { issueKeyOf, projectOfIssue } from '../../lib/projects/issue-fields.ts';
  import IssueProps from './IssueProps.svelte';
  import tp from '../../lib/i18n/catalog/projects.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  // A cross-book pane's views resolve in that pane's book (SPEC-PARTE2 §3.1).
  const paneNotes = usePaneNotes();

  const p: NoteViewProps = $props();
  const readOnly = $derived(books.isReadOnly(p.vaultID));

  let fm = $state<Record<string, unknown>>({});
  let propsRef = $state<{ key(e: KeyboardEvent, n?: number): boolean; isEditing(): boolean } | null>(null);
  const project = $derived(projectOfIssue(p.notePath, paneNotes()));
  const key = $derived(issueKeyOf(p.notePath));
  onMount(() => {
    if (p.active) void tick().then(() => root?.focus({ preventScroll: true }));
  });

  const body = $derived(p.body.replace(/^\s*#\s[^\n]*\n+/, ''));
  const html = $derived(renderMarkdown(body));
  const title = $derived(String(fm.title ?? p.title ?? ''));

  let root = $state<HTMLElement | null>(null);

  let gPending = false;
  function onkey(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || propsRef?.isEditing()) return;
    if ((e.target as HTMLElement).closest('input, select, textarea, a[href], .ip-body')) return;
    const g = gPending;
    gPending = false;
    if (propsRef?.key(e)) return void e.preventDefault();
    switch (e.key) {
      case 'g':
        gPending = true;
        break;
      case 'p':
        if (!g) return;
        openProject();
        break;
      case 'i':
        p.onsource?.();
        break;
      default:
        return;
    }
    e.preventDefault();
  }
  function openProject(): void {
    const id = project ? paneNotes().find((n) => n.path === project)?.id : null;
    if (id) p.opennote?.(id, false);
  }
  const legend = $derived({ mode: 'issue', items: [
    { keys: 'j k', label: tp.issue.fields }, { keys: 'e ⏎', label: tp.issue.edit }, { keys: 'gp', label: tp.issue.project }, { keys: 'i', label: tp.issue.markdown },
  ] });
  function bodyClick(e: MouseEvent): void {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href]');
    if (!a) return;
    e.preventDefault();
    p.onlink?.(a.getAttribute('href') ?? '', e);
  }
  const projectName = $derived.by(() => {
    if (!project) return null;
    const t = paneNotes().find((n) => n.path === project)?.title;
    return t && t !== 'project' ? t : (project.replace(/\/?project\.md$/, '').split('/').pop() ?? tp.issue.projectFallback);
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
<section class="ip" data-space-leader onkeyupcapture={(e) => { if (e.key === ' ' && (e.target as HTMLElement).matches('button, [role="button"]')) e.preventDefault(); }} bind:this={root} tabindex="0" onkeydown={onkey} use:legendWhileFocused={legend} aria-label={`${fmt(tp.issue.aria, { key: key ?? '' })} ${title}`} data-testid="issue-view">
  <header class="ip-bar">
    {#if projectName}<button type="button" class="ip-crumb" onclick={openProject} title={tp.issue.openProjectKey}>{projectName}</button><span class="ip-sep">›</span>{/if}
    {#if key}<span class="ip-key">{key}</span>{/if}
    <span class="ip-spacer"></span>
    {#if p.onsource}<button type="button" class="ui-btn ghost sm" onclick={() => p.onsource?.()} title={tp.issue.editMarkdown}>{tp.issue.note}</button>{/if}
    {#if p.paneControls}{@render p.paneControls()}{/if}
  </header>
  <div class="ip-scroll">
    <article class="ip-page">
      <h1 class="ip-title" data-vt-target="note-title">{title}</h1>
      <IssueProps bind:this={propsRef} vaultID={p.vaultID} noteID={p.noteID} notePath={p.notePath} {readOnly} bind:fm />
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div class="ip-body rendered lumi-prose" onclick={bodyClick}>{@html html}</div>
    </article>
  </div>
</section>

<style>
  .ip { display: flex; flex-direction: column; height: 100%; min-height: 0; outline: none; background: var(--surface-0); }
  .ip-bar { display: flex; align-items: center; gap: var(--sp-2); min-height: 36px; padding: 3px 8px 3px 14px; box-sizing: border-box; border-bottom: 1px solid var(--hairline); font-size: var(--text-sm); }
  .ip-crumb { all: unset; cursor: pointer; color: var(--ink-3); }
  .ip-crumb:hover { color: var(--color-text); text-decoration: underline; }
  .ip-crumb:focus-visible { box-shadow: var(--focus-ring); border-radius: 4px; }
  .ip-sep { color: var(--ink-4, var(--ink-3)); }
  .ip-key { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--accent-ink, var(--accent)); background: var(--accent-wash); border-radius: 5px; padding: 1px 6px; }
  .ip-spacer { flex: 1; }
  .ip-scroll { flex: 1; min-height: 0; overflow: auto; padding: var(--sp-5) clamp(var(--sp-4), 3vw, var(--sp-6)) var(--sp-7); }
  .ip-page { max-width: calc(var(--md-measure) + 2px); margin: 0 auto; }
  .ip-title { margin: 0 0 var(--sp-3); font-size: 2.05em; line-height: 1.12; font-weight: 720; letter-spacing: -0.028em; color: var(--md-heading); text-wrap: balance; }
  .ip-body { outline: none; }
</style>
