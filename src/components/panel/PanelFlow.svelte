<script lang="ts">
  // The panel's flow line (docs/SPEC-QUADRO-VIVO.md §11.1): one quiet line
  // under the properties line, `→ Testando L   ↺ Fazendo H` (forward L,
  // branch J, returns H, or the reopen fallback). It is one panel row:
  // `x` / `Enter` or a click open the move picker (§4.3).
  import { tick } from 'svelte';
  import type { IssueStatus } from '../../lib/ops/core.ts';
  import type { IssueRegistry } from '../../lib/ops/projects2-parse.ts';
  import { flowTransitions, flowStepOf } from '../../lib/ops/flow.ts';
  import { trailDisplay } from '../../lib/ops/trail.ts';
  import { stageColor } from '../../lib/projects2/quadro.svelte.ts';
  import FlowPicker, { type FlowPickItem } from '../projects2/FlowPicker.svelte';
  import tq from '../../lib/i18n/catalog/quadro.ts';
  import tn from '../../lib/i18n/catalog/quiet.ts';

  interface Props {
    status: string;
    reg: IssueRegistry | null;
    flowList: readonly IssueStatus[];
    trail: unknown;
    onmove?: (to: string) => void;
    readOnly?: boolean;
  }
  const { status, reg, flowList, trail, onmove, readOnly = false }: Props = $props();

  const targets = $derived.by(() => {
    const st = reg?.status(status);
    const t = st ? flowTransitions(flowList).targets[st.id] : null;
    if (!t) return null;
    const step = (id: string) => flowStepOf(flowList, id) ?? 99;
    const out: { id: string; key: string; ret: boolean }[] = [...t.forward.map((id) => ({ id, key: 'L', ret: false })), ...t.branch.map((id) => ({ id, key: 'J', ret: false })), ...t.return.map((id) => ({ id, key: 'H', ret: true }))];
    if (!t.return.length && step(status) > Math.min(...flowList.map((s) => step(s.id)))) {
      // "H reabrir": back where it came from (the trail's previous stop).
      const sh = trailDisplay(flowList, trail)?.shown ?? [];
      const prev = [...sh].reverse().find((x) => x !== status);
      if (prev) out.push({ id: prev, key: 'H', ret: true });
    }
    return out;
  });
  const nameOf = (id: string): string => reg?.status(id)?.name ?? id;

  let btn = $state<HTMLElement | null>(null);
  let picking = $state<{ items: FlowPickItem[]; anchor: DOMRect | null } | null>(null);
  function pick(): void {
    if (readOnly || !onmove || !targets?.length) return;
    picking = { items: targets.map((t) => ({ id: t.id, name: nameOf(t.id), color: stageColor(reg?.status(t.id)), off: null })), anchor: btn?.getBoundingClientRect() ?? null };
  }
  function done(to: string | null): void {
    picking = null;
    if (to) onmove?.(to);
    void tick().then(() => btn?.closest<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true }));
  }
</script>

{#if targets?.length}
  <button type="button" class="pf" bind:this={btn} data-prow="flow" data-prow-id="flow" title={tn.flow.title} aria-label={tq.panel.flowLabel} disabled={readOnly || !onmove} onclick={pick} data-testid="panel-flow">
    {#each targets as t (t.id + t.key)}<span class="t"><span class:ret={t.ret}>{t.ret ? '↺' : '→'}</span> {nameOf(t.id)} <kbd>{t.key}</kbd></span>{/each}
  </button>
{/if}
{#if picking}
  <FlowPicker title={tq.move.pickTitle} items={picking.items} anchor={picking.anchor} onpick={(id) => done(id)} onclose={() => done(null)} />
{/if}

<style>
  .pf { all: unset; box-sizing: border-box; cursor: pointer; display: flex; flex-wrap: wrap; gap: 2px 16px; margin: -8px -6px 0; padding: 1px 6px; border-radius: 6px; font-size: 12.5px; color: var(--ink-3); }
  .pf:hover:not(:disabled), .pf:global(.pd-cur) { color: var(--ink-2); }
  .pf:disabled { cursor: default; }
  .ret { color: var(--color-warning); }
  kbd { font: 10.5px var(--font-mono); color: var(--ink-3); }
</style>
