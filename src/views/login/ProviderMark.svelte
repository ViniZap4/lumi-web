<script lang="ts">
  // The mark of a sign-in provider beside its name (provider-marks.ts).
  import { PROVIDER_MARKS, providerMark } from '../../lib/provider-marks.ts';

  const { of, size = 18 }: { of: { icon?: unknown; kind?: unknown }; size?: number } = $props();
  const name = $derived(providerMark(of));
  const mark = $derived(PROVIDER_MARKS[name]);
</script>

<svg width={size} height={size} viewBox="0 0 {mark.box} {mark.box}" data-mark={name} aria-hidden="true" focusable="false"
  stroke={mark.line ? 'currentColor' : undefined} stroke-width={mark.line ? 1.25 : undefined} stroke-linecap="round" stroke-linejoin="round">
  {#each mark.paths as [fill, d] (d)}<path {fill} {d} />{/each}
</svg>

<style>
  svg { flex: none; }
</style>
