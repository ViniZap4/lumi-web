<script lang="ts">
	import { i18n } from '#lib/i18n/use.ts';

	type Props = { label?: string; rows?: number };
	let { label, rows = 3 }: Props = $props();
	const i = i18n();
</script>

<div class="loading" role="status" aria-live="polite">
	<span class="sr-only">{label ?? i.t.common.loading.label}</span>
	{#each { length: rows } as _, k (k)}
		<span class="bar w{k % 4}" aria-hidden="true"></span>
	{/each}
</div>

<style>
	.loading {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		padding: 1.25rem 0;
		/* Quick navigations never show it: it appears only after 160 ms. */
		opacity: 0;
		animation: appear 1ms 160ms forwards;
	}
	@keyframes appear {
		to {
			opacity: 1;
		}
	}
	.w0 {
		width: 92%;
	}
	.w1 {
		width: 78%;
	}
	.w2 {
		width: 64%;
	}
	.w3 {
		width: 50%;
	}
	.bar {
		height: 0.9rem;
		border-radius: var(--radius-sm);
		background: linear-gradient(90deg, var(--color-surface-2), var(--color-selected-bg), var(--color-surface-2));
		background-size: 200% 100%;
		animation: sheen 1.2s linear infinite;
	}
	@keyframes sheen {
		to {
			background-position: -200% 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.bar {
			animation: none;
		}
	}
</style>
