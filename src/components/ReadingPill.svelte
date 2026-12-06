<script lang="ts">
  // The one-line pill of assisted reading (docs/SPEC-LEITURA.md §3.5, §5, §8):
  // pause / resume, progress and "~3 min" left, the speed, and the
  // "Continuar de onde parou" question. It never takes the keyboard: the
  // reading keys live in the shell (lib/reading/session). The first control
  // in focus order is the pause button (screen readers); the lit sentence is
  // announced only after an explicit move, never at the pacer's speed.
  import { untrack } from 'svelte';
  import { readingUi, reading } from '../lib/reading/entry.svelte.ts';
  import { motionAllowed } from '../lib/motion.ts';
  import { fmt } from '../lib/i18n/core.svelte.ts';
  import t from '../lib/i18n/catalog/reading.ts';

  /** "~40 s", "~3 min 10 s", "~12 min" (rounded by the model: §3.5). */
  function left(s: number): string {
    if (s < 60) return fmt(t.time.seconds, { n: Math.max(0, s) });
    const m = Math.floor(s / 60);
    const r = s % 60;
    return r && s < 600 ? fmt(t.time.minutesSeconds, { m, s: r }) : fmt(t.time.minutes, { m });
  }

  // The bar updates at most every 250 ms (§7).
  let shown = $state(readingUi.progress);
  let lastAt = 0;
  $effect(() => {
    const p = readingUi.progress;
    let timer: ReturnType<typeof setTimeout> | null = null;
    untrack(() => {
      const wait = 250 - (performance.now() - lastAt);
      if (wait <= 0 || p === 0 || p === 1) {
        shown = p;
        lastAt = performance.now();
      } else {
        timer = setTimeout(() => {
          shown = p;
          lastAt = performance.now();
        }, wait);
      }
    });
    return () => timer && clearTimeout(timer);
  });

  const pct = $derived(Math.round(shown * 100));
  const moving = motionAllowed();
</script>

<div class="reading-pill" role="region" aria-label={t.region} data-testid="reading-pill" class:ask={!!readingUi.resumeAgo}>
  <button class="rp-btn" type="button" data-testid="reading-toggle" aria-label={readingUi.paused ? t.resume : t.pause} title={readingUi.paused ? t.resume : t.pause} onmousedown={(e) => e.preventDefault()} onclick={() => reading.toggle?.()}>
    {#if readingUi.paused}
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M3 1.5v9l7-4.5z" fill="currentColor" /></svg>
    {:else}
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M3 1.5h2v9H3zm4 0h2v9H7z" fill="currentColor" /></svg>
    {/if}
  </button>
  {#if readingUi.resumeAgo}
    <span class="rp-text" data-testid="reading-resume">{readingUi.resumeAgo}</span>
    <span class="rp-keys">{t.continueKeys}</span>
  {:else}
    <span class="rp-state">{readingUi.ended ? t.done : readingUi.paused ? t.paused : t.running}</span>
    <span class="rp-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={pct} aria-label={fmt(t.progress, { pct })}>
      <i style:transform={moving ? `scaleX(${shown})` : null} style:width={moving ? null : `${pct}%`}></i>
    </span>
    <span class="rp-n">{fmt(t.progress, { pct })}</span>
    {#if !readingUi.ended}<span class="rp-left" data-testid="reading-left">{fmt(t.left, { t: left(readingUi.leftS) })}</span>{/if}
    <span class="rp-wpm">{fmt(t.wpm, { n: readingUi.wpm })}</span>
  {/if}
  <button class="rp-btn" type="button" aria-label={t.exit} title="{t.exit} (Esc)" onmousedown={(e) => e.preventDefault()} onclick={() => reading.exit?.()}>
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" fill="none" /></svg>
  </button>
  <span class="ui-sr-only" aria-live="polite" aria-atomic="true">{readingUi.announce}</span>
</div>

<style>
  .reading-pill {
    position: fixed;
    left: 50%;
    bottom: calc(var(--statusbar-h, 30px) + var(--sp-4, 16px));
    translate: -50% 0;
    z-index: 40;
    display: flex;
    align-items: center;
    gap: var(--sp-3, 12px);
    max-width: min(92vw, 640px);
    padding: 6px 10px;
    border-radius: 999px;
    background: var(--glass-bg-strong, var(--surface-1));
    border: 1px solid var(--border, color-mix(in oklch, var(--color-text) 14%, transparent));
    box-shadow: var(--shadow-pop, 0 8px 28px rgb(0 0 0 / 0.28));
    color: var(--ink-2, var(--color-text));
    font-size: var(--text-sm, 13px);
    font-variant-numeric: tabular-nums;
    animation: ui-rise 360ms var(--spring-bouncy, ease);
  }
  .rp-btn {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }
  .rp-btn:hover { background: var(--accent-soft, transparent); color: var(--accent); }
  .rp-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .rp-state { color: var(--ink-3, inherit); min-width: 4.2em; }
  .rp-bar {
    position: relative;
    width: 96px;
    height: 4px;
    border-radius: 2px;
    background: color-mix(in oklch, var(--color-text) 12%, transparent);
    overflow: hidden;
  }
  .rp-bar i {
    position: absolute;
    inset: 0;
    background: var(--accent);
    transform-origin: left center;
    transition: transform 250ms var(--spring-soft, ease);
  }
  .rp-n { min-width: 2.8em; text-align: right; }
  .rp-left, .rp-wpm, .rp-keys { color: var(--ink-3, inherit); white-space: nowrap; }
  .rp-text { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ask { border-color: var(--accent); }
  @media (max-width: 560px) {
    .rp-wpm, .rp-state { display: none; }
  }
</style>
