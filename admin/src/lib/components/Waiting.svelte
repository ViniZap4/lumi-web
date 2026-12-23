<script lang="ts">
	// How many access requests wait, beside the name of where they are.
	import { i18n } from '#lib/i18n/use.ts';

	let { n }: { n: number } = $props();
	const i = i18n();
</script>

<span class="waiting" data-waiting><span aria-hidden="true">{n > 99 ? '99+' : n}</span><span class="sr-only">{', '}{i.f.plural(i.t.requests.waiting, n)}</span></span>

<style>
	.waiting {
		flex: none;
		min-width: 18px;
		margin-left: 6px;
		padding: 1px 5px;
		border-radius: 9px;
		background: var(--accent-soft);
		color: var(--ink-1);
		font-size: 11px;
		font-weight: 600;
		line-height: 16px;
		text-align: center;
		font-variant-numeric: tabular-nums;
	}
</style>
