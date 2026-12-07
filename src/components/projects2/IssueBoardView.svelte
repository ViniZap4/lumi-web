<script lang="ts">
  // Quadro (SPEC-PROJECTS-V2 §6.1): one column per non-hidden status plus
  // "Outros", cards in rank order. Each column is its own windowed list; the
  // backlog column starts collapsed. Drag a card to a column (status) or onto
  // a card (place before it); `H L` and `J K` do it from the keyboard.
  import type { IssueRegistry } from '../../lib/ops/projects2-parse.ts';
  import { columnOpen, type Column } from '../../lib/projects2/rows.ts';
  import type { Row } from '../../lib/projects2/types.ts';
  import VirtualList from './VirtualList.svelte';
  import IssueCard from './IssueCard.svelte';
  import t from '../../lib/i18n/catalog/projects2.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';

  interface Props {
    columns: readonly Column[];
    reg: IssueRegistry;
    cur: string | null;
    selected: ReadonlySet<string>;
    fresh: ReadonlySet<string>;
    expanded: ReadonlySet<string>;
    /** A filter is active: collapsed columns with matches open. */
    filtering?: boolean;
    label: string;
    onpick: (r: Row, e: MouseEvent) => void;
    onopen: (r: Row) => void;
    ontoggle: (colID: string) => void;
    /** A card dropped: on a column (`before` undefined) or on a card. */
    ondropcard: (path: string, col: Column, before?: Row) => void;
  }
  const { columns, reg, cur, selected, fresh, expanded, filtering = false, label, onpick, onopen, ontoggle, ondropcard }: Props = $props();

  const lists = $state<Record<string, { reveal(i: number): void } | null>>({});
  let dragging = $state<string | null>(null);
  let over = $state<string | null>(null);

  const open = (c: Column): boolean => columnOpen(c, expanded, filtering);

  export function reveal(path: string): void {
    for (const c of columns) {
      const i = c.rows.findIndex((r) => r.path === path);
      if (i >= 0) return lists[c.id]?.reveal(i);
    }
  }

  function drop(e: DragEvent, col: Column, before?: Row): void {
    e.preventDefault();
    e.stopPropagation();
    over = null;
    const p = e.dataTransfer?.getData('text/x-lumi-issue') || dragging;
    dragging = null;
    if (p && p !== before?.path) ondropcard(p, col, before);
  }
</script>

<div class="bd" role="group" aria-label={label}>
  {#each columns as c (c.id)}
    <section class="col" class:over={over === c.id} class:folded={!open(c)} data-col={c.id} aria-label={fmt(t.board.column, { name: c.label, n: c.rows.length })} ondragover={(e) => { e.preventDefault(); over = c.id; }} ondragleave={() => (over = over === c.id ? null : over)} ondrop={(e) => drop(e, c)}>
      <header>
        <button type="button" class="col-t" tabindex="-1" onclick={() => ontoggle(c.id)} aria-expanded={open(c)} title={open(c) ? t.board.collapse : t.board.expand}>{c.label}</button>
        <span class="col-n">{c.rows.length}</span>
      </header>
      {#if open(c)}
        <VirtualList bind:this={lists[c.id]} items={c.rows} rowH={82} keyOf={(r) => r.path} label={c.label} active={cur ? 'p2-r-' + cur : undefined}>
          {#snippet row(r)}
            <IssueCard
              id={'p2-r-' + r.path}
              row={r}
              {reg}
              cur={cur === r.path}
              selected={selected.has(r.path)}
              fresh={fresh.has(r.path)}
              onpick={(e) => onpick(r, e)}
              onopen={() => onopen(r)}
              ondragstart={(e) => { dragging = r.path; e.dataTransfer?.setData('text/x-lumi-issue', r.path); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'; }}
              ondrop={(e) => drop(e, c, r)}
            />
          {/snippet}
        </VirtualList>
        {#if !c.rows.length}<p class="col-empty">{t.board.empty}</p>{/if}
      {/if}
    </section>
  {/each}
</div>

<style>
  .bd { flex: 1; min-height: 0; display: flex; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); overflow-x: auto; scroll-snap-type: x proximity; }
  .col { flex: 0 0 264px; min-height: 0; display: flex; flex-direction: column; border-radius: var(--radius-lg); background: var(--surface-1, var(--surface-0)); border: 1px solid var(--hairline); scroll-snap-align: start; position: relative; transition: background 120ms ease, flex-basis var(--spring-snappy-ms, 200ms) var(--spring-snappy, ease); }
  .col.over { background: var(--accent-wash); }
  .col.folded { flex-basis: 120px; }
  header { display: flex; align-items: baseline; gap: 8px; padding: 8px 10px 6px; }
  .col-t { all: unset; cursor: pointer; font-size: var(--text-xs); text-transform: uppercase; letter-spacing: var(--tracking-caps); color: var(--ink-2); font-weight: 600; }
  .col-t:focus-visible { box-shadow: var(--focus-ring); border-radius: 4px; }
  .col-n { font-size: var(--text-xs); color: var(--ink-3); font-variant-numeric: tabular-nums; }
  .col-empty { position: absolute; top: 44px; left: 0; right: 0; margin: 0; text-align: center; font-size: var(--text-xs); color: var(--ink-3); pointer-events: none; }
  :global(.p2-calm) .col { transition: none; }
  @media (max-width: 720px) { .col { flex-basis: 82%; } }
</style>
