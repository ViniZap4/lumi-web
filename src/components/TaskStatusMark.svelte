<script lang="ts">
  // A task status beside an agenda / Início row (SPEC-PROJECTS §2.3): the
  // status icon in its tone, a modifier badge and, for IN_PROGRESS, the
  // "em andamento" label. Draws nothing for plain `[ ]` / `[x]` (reads
  // carry `status` only for non-GFM markers). The icon rules load on
  // first use (lib/task-status-icons.ts).
  import { renderTaskStatuses } from '../lib/task-status-current.ts';
  import type { StatusSet } from '../lib/ops/status.ts';
  import { statusName, modifierName } from '../lib/task-status-names.ts';
  import t from '../lib/i18n/catalog/tasks.ts';

  interface Props {
    status?: { symbol: string; type: string; modifier?: string } | null;
    /** The item's book's registry (absent: the open book's). */
    set?: StatusSet | null;
  }
  const { status = null, set = null }: Props = $props();

  const st = $derived(status ? (set ?? renderTaskStatuses()).of(status.symbol) : null);
  const token = (t: string | undefined, d: string) => (t && /^[a-z0-9-]{1,32}$/.test(t) ? t : d);
  const plain = $derived(!status || ((status.symbol === ' ' || status.symbol === 'x' || status.symbol === 'X') && !status.modifier));

  $effect(() => {
    if (!plain) void import('../lib/task-status-icons.ts').then((m) => m.ensureStatusStyles());
  });
</script>

{#if status && st && !plain}
  <span class="tsm" data-testid="task-status-mark">
    {#if !(status.symbol === ' ' || status.symbol === 'x' || status.symbol === 'X')}
      <span class="st-mark md-st md-st-i-{token(st.icon, 'circle')} md-st-t-{token(st.tone, 'muted')}" role="img" aria-label={statusName(st)} title={`${statusName(st)} [${status.symbol}]`}></span>
    {/if}
    {#if status.modifier}<span class="tsm-mod tsm-mod-{status.modifier === '!' ? 'imp' : status.modifier === '?' ? 'q' : 'star'}" title={modifierName(status.modifier, true)}>{status.modifier === '*' ? '★' : status.modifier}</span>{/if}
    {#if status.type === 'IN_PROGRESS'}<span class="tsm-label">{t.inProgress}</span>{/if}
  </span>
{/if}

<style>
  .tsm { display: inline-flex; align-items: center; gap: 3px; flex: none; font-size: var(--text-xs); }
  .tsm .st-mark { width: 13px; height: 13px; }
  .tsm-mod { font: 700 9px/1 var(--font-sans, system-ui); padding: 2px 3px; border-radius: 999px; color: var(--color-background); background: var(--color-warning); }
  .tsm-mod-imp { background: var(--color-error); }
  .tsm-label { color: var(--color-accent); white-space: nowrap; }
</style>
