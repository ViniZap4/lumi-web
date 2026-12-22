<script lang="ts">
	import { navigating as pending, page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	import KeyLayer from '#lib/components/KeyLayer.svelte';
	import Lamp from '#lib/components/Lamp.svelte';
	import LoadingState from '#lib/components/LoadingState.svelte';
	import Rail from '#lib/components/Rail.svelte';
	import Toaster from '#lib/components/Toaster.svelte';
	import Tooltip from '#lib/components/Tooltip.svelte';
	import TopBar from '#lib/components/TopBar.svelte';
	import { i18n } from '#lib/i18n/use.ts';
	import { SECTIONS, areaOf } from '#lib/nav.ts';
	import { splitOf } from '#lib/panes.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	const i = i18n();
	const t = $derived(i.t);
	const c = $derived(i.t.common);
	const area = $derived(areaOf(page.url.pathname));
	/** A list with its page beside it stays while the page changes (Split.svelte). */
	const split = $derived(splitOf(page.url.pathname));
	const leaving = $derived(!!pending.to && (split === null || splitOf(pending.to.url.pathname) !== split));
</script>

<a class="skip" href="#conteudo">{c.a11y.skip}</a>

<div class="shell">
	<Rail />
	<div class="page">
		<TopBar org={data.org} features={data.features} server={data.server} theme={data.theme} langPref={data.langPref} token={data.token} />
		<main id="conteudo" tabindex="-1">
			<Lamp />
			{#if leaving}
				<LoadingState />
			{:else}
				{#key split ?? page.url.pathname}
					<div class:enter={!split}>{@render children()}</div>
				{/key}
			{/if}
		</main>
	</div>
	<nav class="bottom" aria-label={c.a11y.sections} data-frame data-rail-nav>
		{#each SECTIONS as s (s.id)}
			<a href={s.items[0].href} aria-current={area?.id !== s.id ? undefined : page.url.pathname === s.items[0].href ? 'page' : 'true'}><Icon name={s.icon} size={18} /><span>{t.nav.sections[s.id]}</span></a>
		{/each}
	</nav>
</div>

<Toaster />
<Tooltip />
<KeyLayer />

<style>
	.skip {
		position: absolute;
		left: -999px;
		top: 0.5rem;
		z-index: 60;
		padding: 0.4rem 0.8rem;
		background: var(--color-primary);
		color: var(--on-primary);
	}
	.skip:focus {
		left: 0.5rem;
	}
	/* A row the keys reach is never under the bars. */
	:global(html) {
		scroll-padding: calc(var(--bar-height) + 8px) 0 calc(var(--line-height) + 8px);
	}
	.shell {
		display: grid;
		grid-template-columns: var(--rail-width) minmax(0, 1fr);
		min-height: 100vh;
	}
	.page {
		min-width: 0;
	}
	.bottom {
		display: none;
	}
	main {
		position: relative;
		isolation: isolate;
		min-width: 0;
		width: 100%;
		/* 800 px of content. */
		max-width: 864px;
		margin: 0 auto;
		padding: 36px 32px calc(var(--line-height) + 48px);
	}
	/* The column is for reading; a matrix takes the room there is. */
	main:has(:global([data-wide])) {
		max-width: none;
	}
	/* The panes have their own column and their own margins. */
	main:focus {
		outline: none;
		box-shadow: none;
	}
	@media (max-width: 1279px) {
		main {
			max-width: 848px;
			padding-inline: 24px;
		}
	}
	@media (max-width: 899px) {
		:global(html) {
			scroll-padding-bottom: calc(var(--nav-height) + var(--line-height) + 8px);
		}
		.shell {
			grid-template-columns: minmax(0, 1fr);
		}
		.bottom {
			position: fixed;
			inset: auto 0 0;
			z-index: 30;
			display: grid;
			grid-template-columns: repeat(6, minmax(0, 1fr));
			height: var(--nav-height);
			border-top: 1px solid var(--frame-edge);
			background: var(--plane-sunk);
		}
		.bottom a {
			position: relative;
			display: flex;
			flex-direction: column;
			align-items: center;
			justify-content: center;
			gap: 3px;
			color: var(--ink-3);
			font-size: 10.5px;
			letter-spacing: -0.02em;
			text-decoration: none;
		}
		.bottom a[aria-current] {
			color: var(--ink-1);
			font-weight: 600;
		}
		.bottom a[aria-current] > :global(svg) {
			color: var(--accent);
		}
		.bottom a:focus-visible {
			box-shadow: inset 0 0 0 2px var(--accent);
		}
		main {
			padding: 14px 12px calc(var(--nav-height) + var(--line-height) + 24px);
		}
	}
	/* The panes have their own column and their own margins, at every width. */
	main:has(> div > :global([data-split])) {
		max-width: none;
		padding: 0;
	}
</style>
