<script lang="ts">
  // One glyph of the dates line-icon set (lib/date-icons.ts): 12–14 px,
  // currentColor, 1.25 px non-scaling stroke. Decorative: the chip or
  // control it sits in carries the label.
  import { DATE_ICON_PATH, type DateIconKind } from '../lib/date-icons.ts';

  const { kind, size = 12 }: { kind: DateIconKind; size?: number } = $props();
</script>

<svg class="d-ic" viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" focusable="false" data-icon={kind}><path d={DATE_ICON_PATH[kind]} fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>

<style>
  .d-ic { flex: none; display: inline-block; vertical-align: -0.125em; }
</style>
