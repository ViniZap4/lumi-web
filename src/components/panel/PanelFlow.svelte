<script lang="ts">
  // The panel's compact flow strip (SPEC-QUADRO-VIVO §11, LUMI-271): one line
  // "Daqui vai para: L Revisão · H reabrir" (forward L, branch J, returns H,
  // or the reopen fallback; "Começo do fluxo" at the first step) and the
  // bounded caminho (last stops, "… N antes", returns as ↺). One row.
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

{#snippet target(id: string, key: string, label: string)}
  <button type="button" class="pf-t" style="--tone: {colorOf(id)}" data-prow="flow" data-prow-id={id} disabled={readOnly || !onmove} onclick={() => onmove?.(id)}><kbd>{key}</kbd>{label}</button>
{/snippet}

{#if goes || (view && view.shown.length)}
  <section class="pf" aria-label={tq.panel.flowLabel} data-testid="panel-flow">
    {#if goes}
      <div class="pf-l">
        <span class="pf-k">{tq.panel.goesInline}</span>
        {#each goes.t.forward as id (id)}{@render target(id, 'L', nameOf(id))}{/each}
        {#each goes.t.branch as id (id)}{@render target(id, 'J', nameOf(id))}{/each}
        {#each goes.t.return as id (id)}{@render target(id, 'H', fmt(tq.panel.goesReturn, { name: nameOf(id) }))}{/each}
        {#if !goes.t.return.length && goes.step > goes.first && reopenTo}{@render target(reopenTo, 'H', tq.panel.reopenShort)}{/if}
        {#if !goes.t.return.length && goes.step <= goes.first && !goes.t.forward.length && !goes.t.branch.length}<span class="muted">{tq.panel.startOfFlow}</span>{/if}
      </div>
    {/if}
    {#if view && view.shown.length}
      <div class="pf-l pf-path" data-testid="issue-trail">
        <span class="pf-k">{tq.panel.pathInline}</span>
        {#if view.before > 0}<span class="more">{fmt(tq.panel.before, { n: view.before })}</span>{/if}
        {#each view.shown as id, i (i)}
          {#if i > 0}{#if view.return_hops[i - 1]}<span class="ret">↺</span>{:else}<span class="arr">→</span>{/if}{/if}
          <span class="stop">{nameOf(id)}</span>
        {/each}
      </div>
    {/if}
  </section>
{/if}

<style>
  .pf { display: grid; gap: 4px; padding: 6px 8px; margin: 0 -8px; border-top: 1px solid var(--hairline-soft, var(--hairline)); font-size: var(--text-xs); }
  .pf-l { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; min-width: 0; color: var(--ink-2); line-height: 1.7; }
  .pf-k { color: var(--ink-3); margin-right: 2px; }
  .pf-k::after { content: ':'; }
  .pf-t { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; padding: 1px 6px 1px 2px; border-radius: 6px; color: var(--tone, var(--ink-2)); }
  .pf-t:hover:not(:disabled) { background: var(--surface-2); }
  .pf-t:disabled { cursor: default; }
  kbd { font: 10px var(--font-mono); padding: 0 4px; border-radius: 4px; background: var(--surface-2); border: 1px solid var(--hairline); color: var(--ink-2); }
  .arr { color: var(--ink-3); }
  .pf-path { font: 11px var(--font-mono); color: var(--ink-3); }
  .stop { color: var(--ink-2); }
  .ret { color: var(--color-warning); }
  .more { font-style: italic; }
  .muted { color: var(--ink-3); }
</style>
