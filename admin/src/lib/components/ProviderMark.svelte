<script lang="ts">
	// The mark of an identity provider, drawn inline as the app draws it (provider-marks.gen.ts). Its name is always beside it.
	import { PROVIDER_MARKS, type ProviderMark } from '#lib/provider-marks.gen.ts';

	let { name, size = 16 }: { name: ProviderMark; size?: number } = $props();
	const mark = $derived(PROVIDER_MARKS[name]);
</script>

<svg width={size} height={size} viewBox="0 0 {mark.box} {mark.box}" data-mark={name} aria-hidden="true" focusable="false"
	stroke={mark.line ? 'currentColor' : undefined} stroke-width={mark.line ? 1.25 : undefined} stroke-linecap="round" stroke-linejoin="round">
	{#each mark.paths as [fill, d] (d)}<path {fill} {d} />{/each}
</svg>
