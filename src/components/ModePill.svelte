<script lang="ts">
  // Vim mode pill (SPEC-PARTE2 §1, "the mode pill morphing between vim
  // modes"): one element whose width and colour glide (snappy spring)
  // from NORMAL to INSERT to VISUAL…, with the label cross-fading. The
  // width comes from a hidden measurer, so the morph never waits on the
  // keystroke that changed the mode. Reduced motion: instant.
  import { springIn } from '../lib/motion.ts';
  import t from '../lib/i18n/catalog/shell.ts';

  interface Props {
    /** normal | insert | visual | replace | plain */
    mode: string;
    label: string;
  }
  const { mode, label }: Props = $props();

  let measureEl = $state<HTMLElement | null>(null);
  let width = $state<number | null>(null);
  $effect(() => {
    void label;
    const w = measureEl?.offsetWidth ?? 0;
    width = w > 0 ? w : null;
  });
  // The label it replaces, fading out behind the new one (CSS animations,
  // so Reduce Motion's global switch covers them).
  let last = '';
  const swap = $derived.by(() => {
    const from = last === label ? '' : last;
    last = label;
    return { label, from };
  });
  // Motion v2: each mode change gives the pill a small bouncy kick.
  let pillEl = $state<HTMLElement | null>(null);
  let lastMode = '';
  $effect(() => {
    const m = mode;
    if (lastMode && m !== lastMode) springIn(pillEl, { scale: 1.18 }, { spring: 'bouncy' });
    lastMode = m;
  });
</script>

<span class="mode-pill" data-mode={mode} data-testid="vim-mode" style={width != null ? `--w: ${width}px` : undefined} title={t.modePill.title} bind:this={pillEl}>
  <span class="measure" bind:this={measureEl} data-label={label} aria-hidden="true"></span>
  {#key swap}
    {#if swap.from}<span class="txt old" data-label={swap.from} aria-hidden="true"></span>{/if}
    <span class="txt" class:new={swap.from}>{label}</span>
  {/key}
</span>

<style>
  .mode-pill {
    --m: var(--color-primary);
    --mi: var(--mode-ink);
    position: relative;
    display: inline-grid;
    flex: none;
    align-self: center;
    box-sizing: content-box;
    width: var(--w, auto);
    height: 1.5em;
    padding: 0 7px;
    border-radius: 4px;
    overflow: hidden;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    line-height: 1.5em;
    background: color-mix(in oklch, var(--m) 16%, transparent);
    color: var(--mi, var(--m));
    box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--m) 28%, transparent), 0 0 12px -3px color-mix(in oklch, var(--m) 55%, transparent);
    transition: width var(--spring-glide-ms, 220ms) var(--spring-glide, ease-out), background var(--dur-fade) ease, color var(--dur-fade) ease, box-shadow var(--dur-fade) ease;
  }
  .mode-pill[data-mode='insert'] { --m: var(--mode-insert); --mi: var(--mode-insert-ink); }
  .mode-pill[data-mode='visual'] { --m: var(--mode-visual); --mi: var(--mode-visual-ink); }
  .mode-pill[data-mode='replace'] { --m: var(--mode-replace); --mi: var(--mode-replace-ink); }
  .mode-pill[data-mode='plain'] { display: none; }
  .txt { grid-area: 1 / 1; white-space: nowrap; }
  .old { opacity: 0; animation: pill-out 84ms linear; }
  .old::after { content: attr(data-label); }
  .new { animation: pill-in 140ms linear; }
  @keyframes pill-in { from { opacity: 0; } }
  @keyframes pill-out { from { opacity: 1; } }
  .measure { position: absolute; visibility: hidden; white-space: nowrap; pointer-events: none; }
  .measure::after { content: attr(data-label); }
</style>
