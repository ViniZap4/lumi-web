<script lang="ts">
  // A Quadro card: key, title, type, priority, estimate, assignee. Drag it to
  // another column (status) or onto a card (place before it); `H L J K` do
  // the same from the keyboard.
  import type { IssueRegistry } from '../../lib/ops/projects2-parse.ts';
  import type { Row } from '../../lib/projects2/types.ts';
  import NoteIcon from '../NoteIcon.svelte';
  import { issueIconId, typeIcons } from '../../lib/icons.ts';
  import { labelName, labelStyle } from '../../lib/projects2/labels.ts';
  import t from '../../lib/i18n/catalog/projects2.ts';

  interface Props {
    id: string;
    row: Row;
    reg: IssueRegistry;
    cur?: boolean;
    selected?: boolean;
    fresh?: boolean;
    onpick: (e: MouseEvent) => void;
    onopen: () => void;
    ondragstart: (e: DragEvent) => void;
    ondrop: (e: DragEvent) => void;
  }
  const { id, row, reg, cur = false, selected = false, fresh = false, onpick, onopen, ondragstart, ondrop }: Props = $props();
  const type = $derived(reg.type(row.type));
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<div {id} class="ic" class:cur class:sel={selected} class:fresh role="option" tabindex="-1" aria-selected={cur || selected} draggable="true" data-row data-path={row.path} onclick={onpick} ondblclick={onopen} {ondragstart} ondragover={(e) => e.preventDefault()} {ondrop}>
  <div class="ic-top"><span class="ic-key">{row.key || '·'}</span><span class="ic-type"><NoteIcon kind={issueIconId(row.type, typeIcons(reg))} size={12} tone={type?.tone ?? null} />{type?.name ?? row.type}</span>{#if row.priority}<span class="ic-prio" data-p={row.priority}>{row.priority}</span>{/if}</div>
  <div class="ic-title">{row.title}</div>
  <div class="ic-foot"><span class="ic-tags">{#each (row.labels ?? []).slice(0, 2) as l (l)}<span class="tag" style={labelStyle(reg, l)} data-testid="issue-tag">#{labelName(reg, l)}</span>{/each}{#if (row.labels?.length ?? 0) > 2}<span class="tag more">+{(row.labels?.length ?? 0) - 2}</span>{/if}<span>{row.est ?? ''}</span></span><span>{row.assignee ? '@' + row.assignee : ''}</span>{#if row.incomplete || row.broken}<span class="ic-flag" title={t.row.broken} aria-label={t.row.broken}>●</span>{/if}</div>
</div>

<style>
  .ic-tags { display: inline-flex; gap: 4px; align-items: baseline; min-width: 0; overflow: hidden; }
  .tag { padding: 0 6px; border-radius: 8px; color: var(--tag, var(--ink-3)); background: color-mix(in oklch, var(--tag, var(--ink-3)) 14%, transparent); white-space: nowrap; }
  .ic-type :global(.note-icon) { vertical-align: -2px; margin-right: 4px; }
  .ic { height: 76px; box-sizing: border-box; margin: 0 var(--sp-2) 6px; padding: 7px 10px; border-radius: var(--radius); background: var(--surface-1, var(--surface-0)); border: 1px solid var(--hairline); display: flex; flex-direction: column; gap: 3px; cursor: grab; overflow: hidden; }
  .ic.cur { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
  .ic.sel { background: var(--accent-wash); }
  .ic.fresh { animation: p2-pop 320ms var(--spring-snappy, ease-out); }
  @keyframes p2-pop { from { transform: scale(0.97); opacity: 0.6; } }
  :global(.p2-calm) .ic.fresh { animation: none; }
  .ic-top { display: flex; gap: 8px; align-items: baseline; font-size: 11px; color: var(--ink-3); }
  .ic-key { font-family: var(--font-mono); }
  .ic-prio { margin-left: auto; font-family: var(--font-mono); }
  .ic-prio[data-p='p0'] { color: var(--color-error); }
  .ic-prio[data-p='p1'] { color: var(--color-warning); }
  .ic-title { font-size: var(--text-sm); line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .ic-foot { margin-top: auto; display: flex; justify-content: space-between; gap: 8px; font-size: 11px; color: var(--ink-3); }
  .ic-flag { color: var(--color-warning); font-size: 8px; }
</style>
