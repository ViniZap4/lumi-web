<script lang="ts">
  // A number that counts up softly to its value (motion v2 "numbers
  // count up"): from 0 on mount, from the previous value on a change.
  // ≤ 420 ms, ease-out, tabular nums; Reduce Motion shows the value.
  import { motionAllowed } from '../lib/motion.ts';

  const { value, format = (n: number) => String(Math.round(n)) }: { value: number; format?: (n: number) => string } = $props();
  let shown = $state(0);
  let from = 0;
  $effect(() => {
    const to = Number.isFinite(value) ? value : 0;
    if (!motionAllowed() || typeof requestAnimationFrame !== 'function' || from === to) {
      shown = to;
      from = to;
      return;
    }
    const a = from;
    const t0 = performance.now();
    const ms = 420;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      shown = a + (to - a) * e;
      if (k < 1) raf = requestAnimationFrame(step);
      else from = to;
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      from = shown;
    };
  });
</script>

<span class="count-up">{format(shown)}</span>

<style>
  .count-up { font-variant-numeric: tabular-nums; }
</style>
