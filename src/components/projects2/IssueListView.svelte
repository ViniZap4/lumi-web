<script lang="ts">
  // Lista (SPEC-PROJECTS-V2 §6.1): rows grouped by status (or flat, by
  // project, type, cycle with `s g`) in rank order, windowed. The keyboard
  // cursor is the shell's; this view draws it and reveals it.
  import type { IssueRegistry } from '../../lib/ops/projects2-parse.ts';
  import type { ProjectNote, Row } from '../../lib/projects2/types.ts';
  import VirtualList from './VirtualList.svelte';
  import IssueRow from './IssueRow.svelte';
  import t from '../../lib/i18n/catalog/projects2.ts';

  /** A group header is a cursor stop too (`h` / `l` fold it, §7); its `id` is `h:<group>`. */
  export type ListItem = { kind: 'head'; id: string; label: string; count: number; folded?: boolean } | { kind: 'row'; id: string; gid: string; row: Row; shared: boolean };

  interface Props {
    items: readonly ListItem[];
    reg: IssueRegistry;
    projects: ReadonlyMap<string, ProjectNote>;
    here: string;
    cur: string | null;
    selected: ReadonlySet<string>;
    fresh: ReadonlySet<string>;
    label: string;
    onpick: (r: Row, e: MouseEvent) => void;
    onopen: (r: Row) => void;
    onstatus: (r: Row) => void;
    /** A click on a group header: the cursor lands on it and it folds / unfolds. */
    onhead?: (id: string) => void;
  }
  const { items, reg, projects, here, cur, selected, fresh, label, onpick, onopen, onstatus, onhead }: Props = $props();

  let vl = $state<{ reveal(i: number): void; page(): number } | null>(null);
  const overview = $derived(projects.get(here)?.overview === true);

  export function reveal(path: string): void {
    const i = items.findIndex((x) => (x.kind === 'row' ? x.row.path === path : x.id === path));
    if (i >= 0) vl?.reveal(i);
  }
  export function page(): number {
    return vl?.page() ?? 10;
  }
</script>

<VirtualList bind:this={vl} {items} rowH={32} keyOf={(it) => it.id} {label} active={cur ? 'p2-r-' + cur : undefined}>
  {#snippet row(it)}
    {#if it.kind === 'head'}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <div class="lh" class:cur={cur === it.id} id={'p2-r-' + it.id} role="option" aria-selected={cur === it.id} tabindex="-1" data-hint-target onclick={() => onhead?.(it.id)}><span class="lh-c" aria-hidden="true">{it.folded ? '▸' : '▾'}</span><span class="lh-l">{it.label}</span><span class="lh-n">{it.count}</span></div>
    {:else}
      <IssueRow
        id={'p2-r-' + it.row.path}
        row={it.row}
        {reg}
        {projects}
        here={overview ? undefined : here}
        cur={cur === it.row.path}
        selected={selected.has(it.row.path)}
        fresh={fresh.has(it.row.path)}
        shared={it.shared}
        onpick={(e) => onpick(it.row, e)}
        onopen={() => onopen(it.row)}
        onstatus={() => onstatus(it.row)}
      />
    {/if}
  {/snippet}
</VirtualList>

<style>
  .lh { height: 32px; box-sizing: border-box; display: flex; align-items: center; gap: 8px; padding: 0 var(--sp-3); font-size: var(--text-xs); color: var(--ink-3); text-transform: uppercase; letter-spacing: var(--tracking-caps); border-bottom: 1px solid var(--hairline); background: var(--surface-0); }
  .lh-n { font-variant-numeric: tabular-nums; }
  .lh { cursor: pointer; }
  .lh.cur { color: var(--ink-1); background: var(--accent-wash); box-shadow: inset 2px 0 0 var(--accent); }
  .lh-c { width: 10px; color: var(--ink-3); }
</style>
