<script lang="ts">
  // The note board's "mover para" picker (SPEC-QUADRO-VIVO §4.3): the flow's
  // lanes (in-flow first) on a flow board, every other lane otherwise. Lazy.
  import FlowPicker from '../projects2/FlowPicker.svelte';
  import { lanePickRows } from '../../lib/kanban/card-tasks.ts';
  import type * as FlowView from '../../lib/kanban/flow-view.ts';
  import tk from '../../lib/i18n/catalog/kanban.ts';

  interface Props {
    root: HTMLElement | null;
    lanes: readonly { index: number; title: string; complete?: boolean }[];
    from: number;
    cardKey: string;
    fv: typeof FlowView | null;
    layout: FlowView.FlowLayout | null;
    /** The lane index picked; -1: closed. */
    onpick: (lane: number) => void;
  }
  const { root, lanes, from, cardKey, fv, layout, onpick }: Props = $props();
  const items = $derived(
    fv && layout ? fv.pickRows(layout, lanes[from]?.title ?? '', (t) => !!lanes.find((l) => l.title === t)?.complete) : lanePickRows(lanes, from, tk.lane.untitled),
  );
  const anchor = $derived(root?.querySelector<HTMLElement>(`[data-card-key="${CSS.escape(cardKey)}"]`)?.getBoundingClientRect() ?? null);
</script>

<FlowPicker title={tk.board.pickTitle} {items} {anchor} onpick={(t) => onpick(lanes.findIndex((l) => l.title === t))} onclose={() => onpick(-1)} />
