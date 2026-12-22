<script lang="ts">
	// A list and the page it opened, side by side. The list keeps its place, its scroll and its search while the pages
	// beside it change; on a phone one of the two is on screen. The keyboard layer moves between them by `data-pane`.
	import type { Snippet } from 'svelte';
	import { navigating, page } from '$app/state';
	import { i18n } from '#lib/i18n/use.ts';
	import EmptyState from './EmptyState.svelte';
	import Lamp from './Lamp.svelte';
	import LoadingState from './LoadingState.svelte';

	type Props = {
		/** The list's own address. */
		root: string;
		id: string;
		title: string;
		count?: string;
		/** The list could not be read; the page beside it stands on its own. */
		failed?: boolean;
		/** Beside the title: the button of `a`. */
		action?: Snippet;
		list: Snippet;
		/** The page beside it: what is open, or what the list's own page says while nothing is. */
		children: Snippet;
	};
	let { root, id, title, count, failed = false, action, list, children }: Props = $props();
	const t = $derived(i18n().t.common.error);
	const open = $derived(page.url.pathname !== root);
	const to = $derived(navigating.to?.url.pathname);
	const going = $derived(to !== undefined && to !== page.url.pathname);
	const beside = $derived(going ? to !== root : open);
</script>

<div class="split" data-split data-open={beside ? '' : undefined}>
	<section class="list" data-pane="list" aria-labelledby={id} tabindex="-1">
		<Lamp />
		<div class="head">
			<svelte:element this={open ? 'h2' : 'h1'} {id} class="title">{title}</svelte:element>
			{#if count}<span class="count">{count}</span>{/if}
			{@render action?.()}
		</div>
		{#if failed}
			<div role="status"><EmptyState title={t.list}><a class="btn small" href={page.url.pathname + page.url.search} data-sveltekit-reload>{t.retry}</a></EmptyState></div>
		{:else}
			{@render list()}
		{/if}
	</section>
	<div class="beside" data-pane="page">
		{#if going}
			<LoadingState />
		{:else}
			{#key page.url.pathname}
				<div class="enter">{@render children()}</div>
			{/key}
		{/if}
	</div>
</div>

<style>
	.split {
		display: grid;
		grid-template-columns: 320px minmax(0, 1fr);
		align-items: start;
	}
	.list {
		position: sticky;
		top: var(--bar-height);
		isolation: isolate;
		height: calc(100vh - var(--bar-height) - var(--line-height));
		padding: 16px 8px 24px;
		overflow: hidden auto;
		overscroll-behavior: contain;
		scroll-padding: 12px;
		border-right: 1px solid var(--hairline-soft);
	}
	.list:focus {
		outline: none;
		box-shadow: none;
	}
	.head {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 34px;
		margin-bottom: 12px;
		padding: 0 8px;
	}
	.title {
		margin: 0;
		font-size: 17px;
		font-weight: 660;
		letter-spacing: -0.016em;
	}
	.count {
		color: var(--ink-3);
		font-variant-numeric: tabular-nums;
	}
	.head > :global(.btn) {
		margin-left: auto;
	}
	.beside {
		width: 100%;
		max-width: 784px;
		min-width: 0;
		margin: 0 auto;
		padding: 32px 32px calc(var(--line-height) + 48px);
	}
	@media (max-width: 1279px) {
		.split {
			grid-template-columns: 288px minmax(0, 1fr);
		}
		.beside {
			max-width: 768px;
			padding-inline: 24px;
		}
	}
	@media (max-width: 899px) {
		.split {
			display: block;
		}
		.list {
			position: relative;
			top: 0;
			height: auto;
			overflow: visible;
			border: 0;
		}
		.list,
		.beside {
			padding: 14px 12px calc(var(--nav-height) + var(--line-height) + 24px);
		}
		.split[data-open] > .list,
		.split:not([data-open]) > .beside {
			display: none;
		}
	}
</style>
