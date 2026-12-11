<script lang="ts">
  // The panel's flow strip (SPEC-QUADRO-VIVO §11, LUMI-271/291): a quiet
  // "Daqui vai para" head, then the targets as text rows with their key cap
  // (forward L, branch J, returns H, or the reopen fallback; "Começo do
  // fluxo" at the first step). The trail's hops live in the Atividade
  // timeline (PanelComments).
  import type { IssueStatus } from '../../lib/ops/core.ts';
  import type { IssueRegistry } from '../../lib/ops/projects2-parse.ts';
  import { flowTransitions, flowStepOf } from '../../lib/ops/flow.ts';
  import { trailDisplay } from '../../lib/ops/trail.ts';
  import { stageColor } from '../../lib/projects2/quadro.svelte.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import tq from '../../lib/i18n/catalog/quadro.ts';

  interface Props {
    status: string;
    reg: IssueRegistry | null;
    flowList: readonly IssueStatus[];
    trail: unknown;
    /** Move the issue to a target (`x` / `Enter` on its row, or a click). */
    onmove?: (to: string) => void;
    readOnly?: boolean;
  }
  const { status, reg, flowList, trail, onmove, readOnly = false }: Props = $props();

  const st = $derived(reg?.status(status) ?? null);
  const view = $derived(trailDisplay(flowList, trail));
  const goes = $derived.by(() => {
    if (!st) return null;
    const t = flowTransitions(flowList).targets[st.id];
    if (!t) return null;
    return { t, step: flowStepOf(flowList, st.id) ?? 0, first: Math.min(...flowList.map((s) => flowStepOf(flowList, s.id) ?? 99)) };
  });
  /** "H reabrir": back where it came from (the trail's previous stop). */
  const reopenTo = $derived.by(() => {
    const sh = view?.shown ?? [];
    for (let i = sh.length - 2; i >= 0; i--) if (sh[i] !== status) return sh[i];
    return flowList.find((s) => (flowStepOf(flowList, s.id) ?? 99) === goes?.first)?.id ?? null;
  });
  const nameOf = (id: string): string => reg?.status(id)?.name ?? id;
  const colorOf = (id: string): string => stageColor(reg?.status(id));
</script>

{#snippet target(id: string, key: string, label: string, quiet = false)}
  <button type="button" class="pf-t" class:quiet style="--tone: {colorOf(id)}" data-prow="flow" data-prow-id={id} disabled={readOnly || !onmove} onclick={() => onmove?.(id)}><kbd>{key}</kbd><span class="lbl">{label}</span></button>
{/snippet}

{#if goes}
  <section class="pf" aria-label={tq.panel.flowLabel} data-testid="panel-flow">
    {#if goes}
      <h3 class="pf-k">{tq.panel.goesInline}</h3>
      <div class="pf-l">
        {#each goes.t.forward as id (id)}{@render target(id, 'L', nameOf(id))}{/each}
        {#each goes.t.branch as id (id)}{@render target(id, 'J', nameOf(id))}{/each}
        {#each goes.t.return as id (id)}{@render target(id, 'H', fmt(tq.panel.goesReturn, { name: nameOf(id) }))}{/each}
        {#if !goes.t.return.length && goes.step > goes.first && reopenTo}{@render target(reopenTo, 'H', tq.panel.reopen, true)}{/if}
        {#if !goes.t.return.length && goes.step <= goes.first && !goes.t.forward.length && !goes.t.branch.length}<span class="muted">{tq.panel.startOfFlow}</span>{/if}
      </div>
    {/if}
  </section>
{/if}

<style>
  .pf { display: grid; gap: 6px; padding-top: 4px; font-size: 13px; }
  .pf-k { margin: 0; font-size: 12.5px; font-weight: 500; color: var(--ink-3); }
  .pf-l { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; min-width: 0; color: var(--ink-2); line-height: 1.7; }
  .pf-t { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 7px; padding: 1px 6px 1px 0; border-radius: 6px; color: var(--ink-1, var(--color-text)); }
  .pf-t::before { content: ''; order: 1; width: 6px; height: 6px; border-radius: 50%; background: var(--tone, var(--ink-3)); }
  .pf-t .lbl { order: 2; }
  .pf-t.quiet { color: var(--ink-3); }
  .pf-t.quiet::before { display: none; }
  .pf-t:hover:not(:disabled) .lbl { color: var(--accent); }
  .pf-t:disabled { cursor: default; }
  kbd { order: 0; font: 10.5px var(--font-mono); min-width: 1.4em; text-align: center; padding: 1px 5px; border-radius: 5px; border: 1px solid var(--hairline); color: var(--ink-2); background: none; }
  .muted { color: var(--ink-3); }
</style>
