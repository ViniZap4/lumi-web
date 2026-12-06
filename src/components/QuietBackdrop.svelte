<script lang="ts">
  // The quiet backdrop (HOME2/HOME3): ambient bloom light, grain and the
  // centred column the book's empty state and Início both sit in. Blooms
  // and motion are off under Reduce Motion (the static light stays).
  import type { Snippet } from 'svelte';
  import { motionAllowed } from '../lib/motion.ts';

  let { host = $bindable(null), label, testid, children }: { host?: HTMLElement | null; label: string; testid?: string; children: Snippet } = $props();

  // Home (motion v2): the ambient light leans away from the pointer.
  let ambientEl = $state<HTMLElement | null>(null);
  $effect(() => {
    const amb = ambientEl;
    const h = host;
    if (!amb || !h || !motionAllowed()) return;
    let raf = 0;
    let px = 0;
    let py = 0;
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const r = h.getBoundingClientRect();
      px = ((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1;
      py = ((e.clientY - r.top) / Math.max(1, r.height)) * 2 - 1;
      if (!raf) raf = requestAnimationFrame(() => {
        raf = 0;
        amb.style.setProperty('--px', px.toFixed(3));
        amb.style.setProperty('--py', py.toFixed(3));
      });
    };
    h.addEventListener('pointermove', move, { passive: true });
    return () => {
      h.removeEventListener('pointermove', move);
      if (raf) cancelAnimationFrame(raf);
    };
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<section class="stage home" bind:this={host} tabindex="-1" aria-label={label} data-testid={testid}>
  <!-- Ambient light: slow, soft blooms of the theme's colours (CSS only,
       transform-animated, absent under Reduce Motion). ~48 s cycle. -->
  <div class="ambient" aria-hidden="true" bind:this={ambientEl}><span class="bloom a"></span><span class="bloom b"></span><span class="bloom c"></span><span class="grain"></span></div>
  <div class="quiet">{@render children()}</div>
</section>

<style>
  .stage { position: relative; flex: 1; min-height: 0; min-width: 0; }
  .home { position: relative; isolation: isolate; overflow-y: auto; outline: none; display: flex; justify-content: center; align-items: center; }
  /* Ambient light: two blooms of the theme's own colours drifting on a
     48 s cycle. Transform-only (compositor), large soft gradients (no
     blur filter), paused while the tab is hidden; none under Reduce
     Motion (the static light stays — calm, not empty). */
  .ambient { position: absolute; inset: 0; z-index: -1; overflow: hidden; pointer-events: none; contain: strict; }
  .bloom { position: absolute; border-radius: 50%; will-change: transform; transition: translate 900ms var(--spring-soft); }
  /* Parallax (motion v2): the light leans away from the pointer, each
     bloom by its own depth (--px/--py ∈ [-1, 1], one write per frame). */
  .bloom.a { translate: calc(var(--px, 0) * -46px) calc(var(--py, 0) * -34px); }
  .bloom.b { translate: calc(var(--px, 0) * 30px) calc(var(--py, 0) * 24px); }
  .bloom.c {
    width: 40vmax; height: 40vmax; left: 38%; top: 18%;
    background: radial-gradient(closest-side, color-mix(in oklch, var(--color-accent) 10%, transparent), transparent);
    translate: calc(var(--px, 0) * -70px) calc(var(--py, 0) * -50px);
    animation: ambient-drift-b calc(var(--dur-ambient) * 0.8) var(--ease-breath) infinite alternate-reverse;
  }
  .bloom.a {
    width: 78vmax; height: 78vmax; left: -22vmax; top: -38vmax;
    background: radial-gradient(closest-side, color-mix(in oklch, var(--color-primary) 24%, transparent), color-mix(in oklch, var(--color-primary) 7%, transparent) 55%, transparent);
    animation: ambient-drift-a var(--dur-ambient) var(--ease-breath) infinite alternate;
  }
  .bloom.b {
    width: 64vmax; height: 64vmax; right: -24vmax; bottom: -34vmax;
    background: radial-gradient(closest-side, color-mix(in oklch, var(--color-secondary) 20%, transparent), color-mix(in oklch, var(--color-accent) 6%, transparent) 60%, transparent);
    animation: ambient-drift-b calc(var(--dur-ambient) * 1.27) var(--ease-breath) infinite alternate;
  }
  :global(:root[data-theme='light']) .bloom.a { opacity: 0.8; }
  /* A whisper of grain keeps big gradients from banding. */
  .grain {
    position: absolute;
    inset: 0;
    opacity: 0.035;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
    mix-blend-mode: overlay;
  }
  .quiet {
    align-self: center;
    width: 100%;
    max-width: 760px;
    display: flex; flex-direction: column; gap: var(--sp-3);
    padding: var(--sp-6) clamp(var(--sp-4), 6vw, 56px) var(--sp-7, 48px);
  }
  /* Staggered rise, one line after the other (DESIGN-LANGUAGE gentle
     spring, ≤ 200 ms of stagger); the global Reduce Motion rule turns
     the animation off, so every line simply stands there. */
  .quiet > :global(*) { animation: quiet-in var(--spring-gentle-ms) var(--spring-gentle) both; }
  .quiet > :global(:nth-child(2)) { animation-delay: 40ms; }
  .quiet > :global(:nth-child(3)) { animation-delay: 60ms; }
  .quiet > :global(:nth-child(4)) { animation-delay: 80ms; }
  @keyframes quiet-in { from { opacity: 0; transform: translateY(10px); } }
  .quiet :global(.q-name) {
    margin: 0;
    font-size: clamp(2rem, 5vw, 3.25rem);
    font-weight: 700;
    letter-spacing: -0.02em;
    line-height: 1.1;
    overflow-wrap: anywhere;
    color: var(--ink-1, var(--color-text));
    background: linear-gradient(90deg, var(--ink-1, var(--color-text)), var(--color-accent));
    -webkit-background-clip: text;
    background-clip: text;
    -webkit-text-fill-color: transparent;
  }
  .quiet :global(.q-sep) { opacity: 0.5; }
</style>
