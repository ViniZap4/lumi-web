<script lang="ts">
	import type { Snippet } from 'svelte';

	type Props = { title: string; description?: string; children?: Snippet };
	let { title, description, children }: Props = $props();
</script>

<div class="empty">
	<p class="title">{title}</p>
	{#if description}<p class="desc">{description}</p>{/if}
	{@render children?.()}
</div>

<style>
	.empty {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.3rem;
		padding: 0.6rem 10px 0.9rem;
	}
	.title {
		margin: 0;
		font-weight: 550;
	}
	.desc {
		margin: 0;
		max-width: 60ch;
		color: var(--color-text-dim);
	}
</style>
