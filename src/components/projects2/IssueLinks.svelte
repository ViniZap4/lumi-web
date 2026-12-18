<script lang="ts" module>
  /** The paste box: a new link, or a new title for one already there. */
  export type LinkBox = { mode: 'add' } | { mode: 'title'; url: string; title: string };
</script>

<script lang="ts">
  // An issue's external links (SPEC-PROJECTS §3.4): one chip per stored item with the kind icon, the label and the `↗`
  // marker; an item that breaks the rules is inert text (never an href). Chips never fetch anything: commit, PR and repo
  // use lumi's own icons and a `url` link shows `link.external`. Opening is a plain `target=_blank` with no opener and
  // no referrer. The paste box validates with the planners' own rules before the parent sends `issue.link.add`.
  import { tick } from 'svelte';
  import NoteIcon from '../NoteIcon.svelte';
  import t from '../../lib/i18n/catalog/projects2.ts';
  import type { IssueLink, IssueLinkRow } from '../../lib/ops/issue-links.ts';

  interface Props {
    rows: readonly IssueLinkRow[];
    /** The chip under the keyboard cursor (-1: none). */
    cursor?: number;
    /** Inside the panel: every chip is a `link` panel row (`data-prow`), walked by `j`/`k` (SPEC-KEYMAP `row: link`). */
    panelRows?: boolean;
    box?: LinkBox | null;
    /** Runs the write; resolves to an error line, or null when it went through. */
    onsubmit?: (url: string, title: string | undefined) => Promise<string | null>;
    oncancel?: () => void;
  }
  const { rows, cursor = -1, panelRows = false, box = null, onsubmit, oncancel }: Props = $props();

  /** Opening a link sends no referrer (SPEC-PROJECTS §3.4). */
  const NO_REFERRER = 'no-referrer' as const;
  const ICON: Record<IssueLink['kind'], string> = { commit: 'link.commit', pr: 'link.pr', repo: 'link.repo', url: 'link.external' };

  let url = $state('');
  let title = $state('');
  let error = $state('');
  let busy = $state(false);
  let urlEl = $state<HTMLInputElement | null>(null);
  let titleEl = $state<HTMLInputElement | null>(null);

  $effect(() => {
    const b = box;
    if (!b) return;
    url = b.mode === 'title' ? b.url : '';
    title = b.mode === 'title' ? b.title : '';
    error = '';
    void tick().then(() => (b.mode === 'title' ? titleEl : urlEl)?.focus());
  });

  async function submit(): Promise<void> {
    if (busy || !box) return;
    busy = true;
    const tl = title.trim();
    error = (await onsubmit?.(url, box.mode === 'title' ? tl : tl || undefined)) ?? '';
    busy = false;
  }

  function onkey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      oncancel?.();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      void submit();
    }
  }
</script>

<ul class="lk-list" data-testid="issue-links">
  {#each rows as r, i (i)}
    <li class:cur={i === cursor}>
      {#if r.link}
        <a
          class="lk"
          href={r.link.url}
          target="_blank"
          rel="noopener noreferrer"
          referrerpolicy={NO_REFERRER}
          tabindex="-1"
          aria-label={`${t.links.kinds[r.link.kind]}, ${r.link.label}`}
          title={r.link.url}
          data-prow={panelRows ? 'link' : undefined}
          data-prow-id={panelRows ? `link:${i}` : undefined}
          data-link-kind={r.link.kind}
          data-testid="issue-link"
        ><NoteIcon kind={ICON[r.link.kind]} size={12} /><span class="lk-l">{r.link.label}</span><span class="lk-x" aria-hidden="true">↗</span></a>
      {:else}
        <span class="lk bad" title={t.links.invalid} data-prow={panelRows ? 'link' : undefined} data-prow-id={panelRows ? `link:${i}` : undefined} data-testid="issue-link-bad">{r.item}</span>
      {/if}
    </li>
  {/each}
</ul>
{#if box}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <form class="lk-box" data-prow-skip onkeydown={onkey} onsubmit={(e) => { e.preventDefault(); void submit(); }} data-testid="issue-link-box">
    <input bind:this={urlEl} bind:value={url} type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder={t.links.url} aria-label={t.links.url} readonly={box.mode === 'title'} aria-invalid={error ? 'true' : undefined} aria-describedby="lk-err" data-testid="issue-link-url" />
    <input bind:this={titleEl} bind:value={title} type="text" autocomplete="off" maxlength="120" placeholder={t.links.titleField} aria-label={t.links.titleField} data-testid="issue-link-title" />
    <div class="lk-row">
      <span class="lk-hint">{t.links.boxHint}</span>
      <button type="button" class="ui-btn ghost sm" onclick={() => oncancel?.()}>{t.links.cancel}</button>
      <button type="submit" class="ui-btn sm" disabled={busy}>{t.links.save}</button>
    </div>
    <p id="lk-err" class="lk-err" role="alert" data-testid="issue-link-error">{error}</p>
  </form>
{/if}

<style>
  .lk-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .lk-list li {
    border-radius: 4px;
    min-width: 0;
  }
  .lk-list li.cur {
    outline: 1px solid var(--accent);
    outline-offset: 1px;
  }
  .lk {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    max-width: 100%;
    color: var(--link, var(--accent));
    text-decoration: none;
    font-size: 0.86em;
  }
  .lk:hover .lk-l {
    text-decoration: underline;
  }
  .lk-l {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .lk-x {
    opacity: 0.7;
  }
  .lk.bad {
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }
  .lk-box {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 4px;
  }
  .lk-box input {
    font: inherit;
    font-size: 0.86em;
    padding: 3px 6px;
    border: 1px solid var(--hairline);
    border-radius: 4px;
    background: var(--bg-2, transparent);
    color: inherit;
  }
  .lk-row {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .lk-hint {
    flex: 1;
    font-size: 0.75em;
    color: var(--ink-3);
  }
  .lk-err {
    margin: 0;
    min-height: 1em;
    font-size: 0.78em;
    color: var(--danger, var(--ink-2));
  }
</style>
