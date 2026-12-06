<script lang="ts">
  // Árvore (SPEC-PROJECTS-V2 §6.1, §4.2): the hierarchy by `parent`, windowed,
  // with fold (`z o c a`, h / l) and each parent's progress over its leaves.
  // A child whose parent is outside the filter shows under a dimmed ghost.
  import type { IssueRegistry } from '../../lib/ops/projects2-parse.ts';
  import type { TreeLine } from '../../lib/projects2/rows.ts';
  import type { ProjectNote, Row } from '../../lib/projects2/types.ts';
  import VirtualList from './VirtualList.svelte';
  import IssueRow from './IssueRow.svelte';

  interface Props {
    lines: readonly TreeLine[];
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
    onfold: (r: Row) => void;
  }
  const { lines, reg, projects, here, cur, selected, fresh, label, onpick, onopen, onstatus, onfold }: Props = $props();

  let vl = $state<{ reveal(i: number): void; page(): number } | null>(null);
  const overview = $derived(projects.get(here)?.overview === true);

  export function reveal(path: string): void {
    const i = lines.findIndex((l) => l.row.path === path);
    if (i >= 0) vl?.reveal(i);
  }
  export function page(): number {
    return vl?.page() ?? 10;
  }
</script>

<VirtualList bind:this={vl} items={lines} rowH={32} keyOf={(l) => l.row.path} {label} active={cur ? 'p2-r-' + cur : undefined}>
  {#snippet row(l)}
    <IssueRow
      id={'p2-r-' + l.row.path}
      row={l.row}
      {reg}
      {projects}
      here={overview ? undefined : here}
      depth={l.depth}
      ghost={l.ghost}
      cur={cur === l.row.path}
      selected={selected.has(l.row.path)}
      fresh={fresh.has(l.row.path)}
      rollup={l.rollup}
      fold={l.parent ? (l.folded ? 'closed' : 'open') : null}
      onpick={(e) => (l.ghost ? undefined : onpick(l.row, e))}
      onopen={() => onopen(l.row)}
      onstatus={() => (l.ghost ? undefined : onstatus(l.row))}
      onfold={() => onfold(l.row)}
    />
  {/snippet}
</VirtualList>
