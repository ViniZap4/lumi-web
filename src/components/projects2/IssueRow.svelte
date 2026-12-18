<script lang="ts">
  // One issue line of Lista and Árvore (SPEC-PROJECTS-V2 §6): status glyph,
  // key, title, type, the OTHER projects it belongs to (all of them in the
  // overview), priority, estimate, assignee. A tree line adds depth, a fold
  // chevron and the progress of its leaves; a ghost ancestor is dimmed.
  import type { IssueRegistry } from '../../lib/ops/projects2-parse.ts';
  import type { Rollup } from '../../lib/projects2/rows.ts';
  import type { ProjectNote, Row } from '../../lib/projects2/types.ts';
  import NoteIcon from '../NoteIcon.svelte';
  import { issueStyle } from '../../lib/kindstyle.ts';
  import { isStrongTone, toneVar } from '../../lib/tones.ts';
  import { editorSettings } from '../../lib/editor-settings.svelte.ts';
  import { labelName, labelStyle } from '../../lib/projects2/labels.ts';
  import t from '../../lib/i18n/catalog/projects2.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';

  interface Props {
    id: string;
    row: Row;
    reg: IssueRegistry;
    projects: ReadonlyMap<string, ProjectNote>;
    /** The project of this view: its own chip is redundant (not in the overview). */
    here?: string;
    depth?: number;
    ghost?: boolean;
    cur?: boolean;
    selected?: boolean;
    fresh?: boolean;
    /** The row sits under several project groups (`group:project`): ⧉. */
    shared?: boolean;
    rollup?: Rollup;
    /** A quiet trailing note (Ciclo: "levada → S92" on an issue a close carried out). */
    note?: string;
    noteTitle?: string;
    fold?: 'open' | 'closed' | null;
    onpick: (e: MouseEvent) => void;
    onopen: () => void;
    onstatus?: () => void;
    onfold?: () => void;
  }
  const { id, row, reg, projects, here, depth = 0, ghost = false, cur = false, selected = false, fresh = false, shared = false, rollup, note, noteTitle, fold = null, onpick, onopen, onstatus, onfold }: Props = $props();

  const stem = (p: string): string => (p.split('/').pop() ?? p).replace(/\.md$/, '');
  const chips = $derived(row.projects.filter((p) => p !== here).map((p) => projects.get(p)?.title ?? stem(p)));
  const status = $derived(reg.status(row.status));
  const statusName = $derived(status?.name ?? row.status);
  const type = $derived(reg.type(row.type));
  // Issue type colour (SPEC-CORES-TIPOS §5.3): the icon takes the type's
  // tone; a `-strong` tone draws a filled chip. Titles and keys stay ink.
  const ts = $derived(issueStyle(row.type, reg.types));
  const filled = $derived(isStrongTone(ts.tone) && editorSettings.value.kindTones ? toneVar(ts.tone) : null);
  const flags = $derived([row.incomplete && t.row.incomplete, row.broken && t.row.broken, row.broken_parent && t.row.brokenParent, row.duplicate_key && t.row.dupKey].filter(Boolean) as string[]);
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<div {id} class="ir" class:cur class:sel={selected} class:ghost class:fresh role="option" tabindex="-1" aria-selected={cur || selected} data-row data-path={row.path} style="--d: {depth}" onclick={onpick} ondblclick={onopen}>
  {#if fold !== null || depth > 0}
    <button type="button" class="ir-fold" class:ph={fold === null} tabindex="-1" aria-label={fold === 'closed' ? t.tree.unfold : t.tree.fold} onclick={(e) => { e.stopPropagation(); onfold?.(); }}>{fold === 'closed' ? '▸' : fold === 'open' ? '▾' : ''}</button>
  {/if}
  <button type="button" class="ir-st" data-cat={row.category} tabindex="-1" aria-label={fmt(t.row.statusIs, { status: statusName })} title={statusName} onclick={(e) => { e.stopPropagation(); onstatus?.(); }}><span class="dot"></span></button>
  <span class="ir-key">{row.key || '·'}</span>
  <span class="ir-title" class:done={row.category === 'done' || row.category === 'canceled'}>{row.title}{#if shared}<span class="ir-shared" title={t.row.shared} aria-label={t.row.shared}> ⧉</span>{/if}{#each (row.labels ?? []).slice(0, 3) as l (l)}<span class="tag" style={labelStyle(reg, l)} data-testid="issue-tag">#{labelName(reg, l)}</span>{/each}{#if (row.labels?.length ?? 0) > 3}<span class="tag more">+{(row.labels?.length ?? 0) - 3}</span>{/if}{#if note}<span class="ir-note" title={noteTitle} data-testid="issue-row-note">{note}</span>{/if}</span>
  {#if flags.length}<span class="ir-flag" title={flags.join(' · ')} aria-label={flags.join(' · ')}>●</span>{/if}
  {#if rollup}<span class="ir-roll" title={fmt(t.tree.progress, { done: rollup.done, leaves: rollup.leaves })}><span class="bar" style="--p: {rollup.percent}%"></span><span class="pct">{rollup.percent}%</span></span>{/if}
  <span class="ir-type" class:filled={!!filled} style={filled ? `--chip: ${filled}` : undefined} title={type?.name ?? row.type} data-type={row.type}><NoteIcon kind={ts.icon} size={12} tone={filled ? null : ts.tone} dash={!!ts.unregistered} />{type?.name ?? row.type}</span>
  <span class="ir-chips">{#each chips.slice(0, 2) as c (c)}<span class="chip">{c}</span>{/each}{#if chips.length > 2}<span class="chip more">+{chips.length - 2}</span>{/if}</span>
  <span class="ir-prio" data-p={row.priority}>{row.priority ?? ''}</span>
  <span class="ir-est">{row.est ?? ''}</span>
  <span class="ir-who" title={row.assignee ?? ''}>{row.assignee ? '@' + row.assignee : ''}</span>
</div>

<style>
  .tag { display: inline-block; text-decoration: none; margin-left: 6px; font-size: 11px; padding: 0 6px; border-radius: 8px; color: var(--tag, var(--ink-3)); background: color-mix(in oklch, var(--tag, var(--ink-3)) 14%, transparent); white-space: nowrap; }
  .ir-type :global(.note-icon) { vertical-align: -2px; margin-right: 4px; }
  .ir {
    display: grid; align-items: center; height: 32px; box-sizing: border-box; padding: 0 var(--sp-3) 0 calc(var(--sp-3) + var(--d) * 18px);
    grid-template-columns: auto auto 7.5ch minmax(0, 1fr) auto auto auto 3ch 3ch 12ch; column-gap: 8px; cursor: default;
    border-bottom: 1px solid transparent; font-size: var(--text-sm); position: relative;
  }
  .ir.cur { background: var(--accent-wash); box-shadow: inset 2px 0 0 var(--accent); }
  .ir.sel { background: color-mix(in oklch, var(--accent) 12%, transparent); }
  .ir.ghost { opacity: 0.5; }
  .ir.fresh { animation: p2-flash 700ms var(--ease, ease-out); }
  @keyframes p2-flash { from { background: color-mix(in oklch, var(--accent) 28%, transparent); } }
  :global(.p2-calm) .ir.fresh { animation: none; }
  .ir-fold { all: unset; width: 14px; text-align: center; color: var(--ink-3); cursor: pointer; font-size: 11px; }
  .ir-fold.ph { visibility: hidden; }
  .ir-st { all: unset; cursor: pointer; display: grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; }
  .ir-st:focus-visible { box-shadow: var(--focus-ring); }
  .dot { width: 10px; height: 10px; border-radius: 50%; border: 1.5px solid var(--ink-3); box-sizing: border-box; }
  [data-cat='backlog'] .dot { border-style: dotted; }
  [data-cat='active'] .dot { border-color: var(--accent); background: linear-gradient(90deg, var(--accent) 50%, transparent 50%); }
  [data-cat='done'] .dot { border-color: var(--ok, var(--color-success)); background: var(--ok, var(--color-success)); }
  [data-cat='canceled'] .dot { border-style: dashed; opacity: 0.6; }
  .ir-key { font-family: var(--font-mono); font-size: 11px; color: var(--ink-3); white-space: nowrap; }
  .ir-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  .ir-title.done { color: var(--ink-3); text-decoration: line-through; text-decoration-color: color-mix(in oklch, var(--ink-3) 50%, transparent); }
  .ir-shared { color: var(--ink-3); }
  .ir-note { margin-left: 8px; font-size: 11px; color: var(--ink-3); }
  .ir-flag { color: var(--color-warning); font-size: 8px; }
  .ir-roll { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; color: var(--ink-3); }
  .bar { width: 44px; height: 4px; border-radius: 2px; background: var(--surface-2); position: relative; overflow: hidden; }
  .bar::after { content: ''; position: absolute; inset: 0 auto 0 0; width: var(--p); background: var(--accent); }
  .pct { font-variant-numeric: tabular-nums; }
  .ir-type { font-size: 11px; color: var(--ink-3); white-space: nowrap; }
  .ir-type.filled { padding: 0 6px; border-radius: 8px; background: var(--chip); color: var(--color-background); font-weight: 600; }
  .ir-chips { display: inline-flex; gap: 4px; min-width: 0; }
  .chip { font-size: 11px; padding: 0 6px; border-radius: 8px; background: var(--surface-2); color: var(--ink-2); white-space: nowrap; max-width: 12ch; overflow: hidden; text-overflow: ellipsis; }
  .chip.more { color: var(--ink-3); }
  .ir-prio { font-size: 11px; font-family: var(--font-mono); color: var(--ink-3); text-align: right; }
  .ir-prio[data-p='p0'] { color: var(--color-error); }
  .ir-prio[data-p='p1'] { color: var(--color-warning); }
  .ir-est { font-size: 11px; font-variant-numeric: tabular-nums; color: var(--ink-3); text-align: right; }
  .ir-who { font-size: 11px; color: var(--ink-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  @media (max-width: 720px) {
    .ir { height: 44px; grid-template-columns: auto auto minmax(0, 1fr) auto; padding-right: var(--sp-2); }
    .ir-key, .ir-type, .ir-chips, .ir-est, .ir-who, .ir-roll { display: none; }
    .ir-key { display: none; }
  }
</style>
