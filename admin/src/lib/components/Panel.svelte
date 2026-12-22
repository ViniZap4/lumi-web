<script lang="ts">
	// One section of a page in one box: title, count, its link, and what it holds. Never one inside another; a section
	// without a box of its own does not exist on a page made of these.
	import type { Snippet } from 'svelte';

	type Props = {
		/** Names the section for assistive tech, and tells the row cursor where one section ends (`rowKind`). */
		id: string;
		title: string;
		count?: number | string;
		link?: { href: string; label: string };
		/** What adds to this section, in its header. */
		action?: Snippet;
		children: Snippet;
		'data-testid'?: string;
	};
	let { id, title, count, link, action, children, ...rest }: Props = $props();
</script>

<section class="panel" aria-labelledby={id} {...rest}>
	<header>
		<h2 {id}>{title}</h2>
		{#if count !== undefined}<span class="count">{count}</span>{/if}
		{#if link}<a class="link" href={link.href}>{link.label}</a>{/if}
		{#if action}<div class="action">{@render action()}</div>{/if}
	</header>
	{@render children()}
</section>

<style>
	.panel {
		--inset: 16px;
		position: relative;
		margin: 0 0 16px;
		padding-bottom: 6px;
	}
	/* Behind the lamp, which sits between the panel and its text (Lamp.svelte). */
	.panel::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -2;
		border-radius: 12px;
		background: var(--plane-panel);
		box-shadow: inset 0 0 0 1px var(--panel-edge);
	}
	header {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 8px;
		padding: 13px var(--inset) 9px;
	}
	h2 {
		margin: 0;
		font-size: 13.5px;
		font-weight: 640;
	}
	.count {
		color: var(--ink-3);
		font-variant-numeric: tabular-nums;
	}
	.link {
		margin-left: auto;
		font-size: 12.5px;
	}
	.action {
		margin: -3px 0 -3px auto;
	}
	.link + .action {
		margin-left: 8px;
	}
	.panel > :global(p) {
		margin: 0;
		padding: 1px var(--inset) 11px;
		color: var(--ink-3);
	}
	@media (max-width: 719px) {
		.panel {
			--inset: 12px;
		}
	}
</style>
