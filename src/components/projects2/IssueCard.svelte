<script lang="ts">
  // A Quadro card: key, title, type, priority, estimate, assignee. Drag it to
  // another column (status) or onto a card (place before it); `H L J K` do
  // the same from the keyboard.
  import type { IssueRegistry } from '../../lib/ops/projects2-parse.ts';
  import type { Row } from '../../lib/projects2/types.ts';
  import NoteIcon from '../NoteIcon.svelte';
  import { issueStyle } from '../../lib/kindstyle.ts';
  import { isStrongTone, toneInk, toneVar } from '../../lib/tones.ts';
  import { editorSettings } from '../../lib/editor-settings.svelte.ts';
  import { labelName, labelStyle } from '../../lib/projects2/labels.ts';
  import t from '../../lib/i18n/catalog/projects2.ts';
  import tq from '../../lib/i18n/catalog/quadro.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  import type { IssueStats } from '../../lib/projects2/quadro.svelte.ts';
  import TaskProgressBar from './TaskProgressBar.svelte';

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
    ondragend?: (e: DragEvent) => void;
    ondrop: (e: DragEvent) => void;
    /** The flow board's card (SPEC-QUADRO-VIVO §3): auto height, chips
     *  (overdue, returns, comments) and the task progress bar. */
    flow?: boolean;
    stats?: IssueStats | null;
  }
  const { id, row, reg, cur = false, selected = false, fresh = false, onpick, onopen, ondragstart, ondragend, ondrop, flow = false, stats = null }: Props = $props();
  const late = $derived(stats?.tasks.late ?? 0);
  const rets = $derived(stats?.returns ?? 0);
  const com = $derived(stats?.comments ?? { total: 0, open: 0 });
  const type = $derived(reg.type(row.type));
  // Issue type colour (SPEC-CORES-TIPOS §5.3): the icon takes the type's
  // tone; a `-strong` tone draws a filled chip. Titles and keys stay ink.
  const ts = $derived(issueStyle(row.type, reg.types));
  const filled = $derived(isStrongTone(ts.tone) && editorSettings.value.kindTones ? toneVar(ts.tone) : null);
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<div {id} class="ic" class:flow class:cur={cur && !flow} class:sel={selected} class:fresh role="option" tabindex="-1" aria-selected={cur || selected} draggable="true" data-row data-path={row.path} onclick={onpick} ondblclick={onopen} {ondragstart} {ondragend} ondragover={(e) => e.preventDefault()} {ondrop}>
  <div class="ic-top"><span class="ic-key">{row.key || '·'}</span><span class="ic-type" class:filled={!!filled} style={filled ? `--chip: ${filled}; --chip-ink: ${toneInk(ts.tone)}` : undefined} data-type={row.type}><NoteIcon kind={ts.icon} size={12} tone={filled ? null : ts.tone} dash={!!ts.unregistered} />{type?.name ?? row.type}</span>{#if row.priority}<span class="ic-prio" data-p={row.priority}>{row.priority}</span>{/if}</div>
  <div class="ic-title">{row.title}</div>
  <div class="ic-foot"><span class="ic-tags">{#each (row.labels ?? []).slice(0, 2) as l (l)}<span class="tag" style={labelStyle(reg, l)} data-testid="issue-tag">#{labelName(reg, l)}</span>{/each}{#if (row.labels?.length ?? 0) > 2}<span class="tag more">+{(row.labels?.length ?? 0) - 2}</span>{/if}<span>{row.est ?? ''}</span></span><span>{row.assignee ? '@' + row.assignee : ''}</span>{#if row.incomplete || row.broken}<span class="ic-flag" title={t.row.broken} aria-label={t.row.broken}>●</span>{/if}</div>
  {#if flow && (late || rets || com.total)}
    <div class="ic-chips">
      {#if late}<span class="qchip late" data-testid="chip-late">{plural(tq.progress.late, late)}</span>{/if}
      {#if rets}<span class="qchip ret" data-testid="chip-returns">{plural(tq.card.returns, rets)}</span>{/if}
      {#if com.total}<span class="qchip comments" class:quiet={!com.open} title={plural(tq.card.commentsTitle, com.total, { open: com.open })} data-testid="chip-comments">{fmt(tq.card.comments, { n: com.total })}</span>{/if}
    </div>
  {/if}
  {#if flow && stats}<TaskProgressBar done={stats.tasks.done} doing={stats.tasks.doing} todo={stats.tasks.todo} />{/if}
</div>

<style>
  .ic-tags { display: inline-flex; gap: 4px; align-items: baseline; min-width: 0; overflow: hidden; }
  .tag { padding: 0 6px; border-radius: 8px; color: var(--tag, var(--ink-3)); background: color-mix(in oklch, var(--tag, var(--ink-3)) 14%, transparent); white-space: nowrap; }
  .ic-type :global(.note-icon) { vertical-align: -2px; margin-right: 4px; }
  .ic-type.filled { padding: 0 6px; border-radius: 8px; background: var(--chip); color: var(--chip-ink); font-weight: 600; }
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
  .ic.flow { height: auto; margin: 0; padding: 10px 12px; gap: 4px; background: var(--surface-2, var(--surface-1)); border-radius: 10px; transition: border-color 140ms, box-shadow 140ms; }
  .ic.flow:hover { border-color: color-mix(in oklch, var(--accent) 35%, var(--hairline)); box-shadow: 0 6px 18px -12px rgb(var(--shadow-rgb, 0 0 0) / 0.6); }
  .ic.flow .ic-foot { margin-top: 2px; }
  .ic-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; font: 11px var(--font-mono); }
  .qchip { border: 1px solid var(--hairline); border-radius: 4px; padding: 0 5px; line-height: 16px; color: var(--ink-2); white-space: nowrap; }
  .qchip.late { color: var(--color-warning); border-color: color-mix(in oklch, var(--color-warning) 45%, var(--hairline)); background: color-mix(in oklch, var(--color-warning) 8%, transparent); }
  .qchip.ret { color: var(--color-warning); border-color: color-mix(in oklch, var(--color-warning) 40%, var(--hairline)); background: color-mix(in oklch, var(--color-warning) 7%, transparent); }
  .qchip.comments.quiet { color: var(--ink-3); }
</style>
