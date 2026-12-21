<script lang="ts">
	import type { Snippet } from 'svelte';

	type Props = {
		title: string;
		/** Set after the title, quieter: a username, a slug. */
		id?: string;
		/** One quiet sentence. */
		subtitle?: string;
		/** The list a detail page belongs to; several for a nested one. */
		back?: { href: string; label: string } | readonly { href: string; label: string }[];
		/** Keep the actions over a form column, not at the edge of the page. */
		narrow?: boolean;
		actions?: Snippet;
		meta?: Snippet;
	};
	let { title, id, subtitle, back, narrow = false, actions, meta }: Props = $props();
	const trail = $derived(back === undefined ? [] : 'href' in back ? [back] : back);
	const uid = $props.id();
</script>

<header class="page-header" class:narrow>
	{#if trail.length}
		<nav class="back" aria-labelledby="{uid}-t">
			<span aria-hidden="true">‹</span>
			{#each trail as b, n (b.href)}{#if n}<span aria-hidden="true">/</span>{/if}<a href={b.href}>{b.label}</a>{/each}
		</nav>
	{/if}
	<div class="line">
		<h1 id="{uid}-t">{title}{#if id}{' '}<span class="mono id">{id}</span>{/if}</h1>
		{#if actions}<div class="actions">{@render actions()}</div>{/if}
	</div>
	{#if subtitle}<p class="subtitle">{subtitle}</p>{/if}
	{@render meta?.()}
</header>

<style>
	.page-header {
		margin: 0 0 1.1rem;
	}
	.narrow {
		max-width: var(--form-width);
	}
	.back {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		margin-bottom: 0.4rem;
		font-size: 0.86rem;
		color: var(--color-text-dim);
	}
	.back a {
		color: inherit;
		text-decoration: none;
	}
	.back a:hover {
		color: var(--color-primary);
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem 0.6rem;
		min-height: 30px;
	}
	h1 {
		flex: 1 1 15rem;
		min-width: 0;
		margin: 0;
		font-size: 20px;
		font-weight: 660;
		letter-spacing: -0.015em;
		overflow-wrap: anywhere;
	}
	.id {
		font-size: 13px;
		font-weight: 400;
		letter-spacing: 0;
		color: var(--color-text-dim);
	}
	.subtitle {
		margin: 0.2rem 0 0;
		max-width: 72ch;
		color: var(--color-text-dim);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		align-items: center;
	}
</style>
