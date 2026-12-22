<script lang="ts">
	import type { Snippet } from 'svelte';

	type Props = {
		title: string;
		/** Before the sentence, in mono: a @username, a slug. */
		id?: string;
		/** One quiet sentence. */
		subtitle?: string;
		/** The list a detail page belongs to; several for a nested one. */
		back?: { href: string; label: string } | readonly { href: string; label: string }[];
		/** Keep the actions over a form column, not at the edge of the page. */
		narrow?: boolean;
		/** The front door (overview): the large title over the glow. */
		front?: boolean;
		/** What stands beside the title: a person's disc. */
		lead?: Snippet;
		actions?: Snippet;
		meta?: Snippet;
	};
	let { title, id, subtitle, back, narrow = false, front = false, lead, actions, meta }: Props = $props();
	const trail = $derived(back === undefined ? [] : 'href' in back ? [back] : back);
	const uid = $props.id();
</script>

<header class="page-header" class:narrow class:front data-front={front ? '' : undefined}>
	{#if trail.length}
		<nav class="back" aria-labelledby="{uid}-t">
			<span aria-hidden="true">‹</span>
			{#each trail as b, n (b.href)}{#if n}<span aria-hidden="true">/</span>{/if}<a href={b.href}>{b.label}</a>{/each}
		</nav>
	{/if}
	<div class="line">
		{@render lead?.()}
		<div class="words">
			<h1 id="{uid}-t">{title}</h1>
			{#if id || subtitle}<p class="subtitle">{#if id}<span class="mono">{id}</span>{#if subtitle}{' · '}{/if}{/if}{subtitle ?? ''}</p>{/if}
			{@render meta?.()}
		</div>
		{#if actions}<div class="actions">{@render actions()}</div>{/if}
	</div>
</header>

<style>
	.page-header {
		margin: 0 0 26px;
	}
	.narrow {
		max-width: var(--form-width);
	}
	.back {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		margin-bottom: 8px;
		font-size: 12px;
		color: var(--ink-3);
	}
	.back a {
		color: inherit;
		text-decoration: none;
	}
	.back a:hover {
		color: var(--accent);
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 10px 14px;
	}
	.words {
		flex: 1 1 15rem;
		min-width: 0;
	}
	h1 {
		margin: 0;
		font-size: 28px;
		line-height: 1.15;
		font-weight: 680;
		letter-spacing: -0.028em;
		overflow-wrap: anywhere;
	}
	.front {
		margin: 26px 0 36px;
	}
	.front h1 {
		width: fit-content;
		max-width: 100%;
		padding-bottom: 3px;
		font-size: 40px;
		line-height: 1.1;
		font-weight: 700;
		background: linear-gradient(90deg, var(--ink-1), var(--color-accent));
		background-clip: text;
		-webkit-text-fill-color: transparent;
	}
	@media (forced-colors: active) {
		.front h1 {
			background: none;
			-webkit-text-fill-color: currentColor;
		}
	}
	.subtitle,
	.words > :global(p) {
		margin: 6px 0 0;
		max-width: 76ch;
		color: var(--ink-3);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		align-items: center;
	}
	@media (max-width: 899px) {
		h1 {
			font-size: 24px;
		}
		.front {
			margin: 14px 0 28px;
		}
		.front h1 {
			font-size: 32px;
		}
	}
</style>
