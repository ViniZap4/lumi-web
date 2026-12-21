<script module lang="ts">
	export type LegendItem = { keys: string; label: string };
</script>

<script lang="ts">
	type Props = { items: readonly LegendItem[]; label: string; notice?: string };
	let { items, label, notice = '' }: Props = $props();
</script>

<!-- The bottom line of keys valid right now (SPEC-ADMIN §6). A polite live region only for the notice. -->
<footer class="legend" data-hint-skip aria-label={label}>
	{#if notice}
		<p class="notice" role="status">{notice}</p>
	{:else}
		<ul>
			{#each items as it (it.keys + it.label)}
				<li><kbd>{it.keys}</kbd> <span>{it.label}</span></li>
			{/each}
		</ul>
	{/if}
</footer>

<style>
	.legend {
		position: fixed;
		left: var(--sidebar-width);
		right: 0;
		bottom: 0;
		z-index: 30;
		display: flex;
		align-items: center;
		min-height: 2rem;
		padding: 0.3rem 1rem;
		border-top: 1px solid var(--color-border);
		background: color-mix(in srgb, var(--color-surface) 94%, transparent);
		backdrop-filter: blur(6px);
		font-size: 0.78rem;
		color: var(--color-text-dim);
	}
	ul {
		display: flex;
		flex-wrap: wrap;
		gap: 0.2rem 1rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	kbd {
		padding: 0 0.35em;
		border: 1px solid var(--color-border);
		border-radius: 4px;
		background: var(--color-background);
		color: var(--color-text);
		font-family: var(--font-mono);
		font-size: 0.74rem;
	}
	.notice {
		margin: 0;
		color: var(--color-warning);
	}
	@media (max-width: 899px) {
		.legend {
			left: 0;
		}
		/* One line on a narrow window: the first keys, and `?` for the rest. */
		li:nth-child(n + 5):not(:last-child) {
			display: none;
		}
	}
	@media (pointer: coarse) {
		.legend {
			display: none;
		}
	}
</style>
