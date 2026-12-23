<script lang="ts">
	// The menu at the side. It has two states and only its button or its key changes them; compact shows icons, and
	// Tooltip.svelte names them. The state is on <html>, put there by the server, so nothing moves while the page loads:
	// the styles here only ask how wide the menu is. An icon stands at the same place in both.
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import Icon from './Icon.svelte';
	import Waiting from './Waiting.svelte';
	import { i18n } from '#lib/i18n/use.ts';
	import { RAIL_KEY } from '#lib/keys/keymap.ts';
	import { SECTIONS, areaOf, type NavSection } from '#lib/nav.ts';

	const i = i18n();
	const t = $derived(i.t);
	const c = $derived(i.t.common);
	const area = $derived(areaOf(page.url.pathname));
	const here = (s: NavSection) => (area?.id !== s.id ? undefined : page.url.pathname === s.items[0].href ? 'page' : 'true');
	/** The entries that open a group: the front page, the people and what is theirs, the server and its door. */
	const FIRST: readonly NavSection['id'][] = ['people', 'entry'];
	/** Requests that wait, on the entry they are in. */
	const waiting = $derived<number>(page.data.requests ?? 0);
	let rail: HTMLElement | undefined = $state();
</script>

<aside class="rail" data-frame data-tips="side" bind:this={rail}>
	<a class="brand" href="/" data-tip="{c.brand.name} {c.brand.tagline}"><span class="mark" aria-hidden="true"></span><span class="name" data-name>{c.brand.name} <small>{c.brand.tagline}</small></span></a>
	<nav aria-label={c.a11y.sections} data-rail-nav>
		{#each SECTIONS as s (s.id)}
			{@const key = s.items[0].key}
			<a class:first={FIRST.includes(s.id)} href={s.items[0].href} aria-current={here(s)} aria-keyshortcuts={key ? `g ${key}` : undefined} data-tip={t.nav.sections[s.id]} data-tip-keys={key ? `g ${key}` : undefined}>
				<Icon name={s.icon} size={18} /><span class="name" data-name>{t.nav.sections[s.id]}</span>{#if s.id === 'entry' && waiting > 0}<Waiting n={waiting} />{/if}{#if key}<kbd aria-hidden="true">g {key}</kbd>{/if}
			</a>
		{/each}
	</nav>
	<!-- Two buttons, one on screen: each says what it does, and the form works before the page's script does. -->
	<form
		method="POST"
		action="/trilho"
		use:enhance={({ formData, submitter }) => {
			const had = document.activeElement === submitter;
			const state = formData.get('trilho') === 'open' ? 'open' : 'compact';
			document.documentElement.dataset.rail = state;
			if (had) rail?.querySelector<HTMLElement>(`[data-rail-toggle]:not([value="${state}"])`)?.focus();
			// The cookie is set; staying on the page is the point.
			return async () => {};
		}}
	>
		<input type="hidden" name="voltar" value={page.url.pathname} />
		<button class="fold" type="submit" name="trilho" value="compact" data-rail-toggle aria-expanded="true" aria-keyshortcuts={RAIL_KEY}><Icon name="fold" size={18} /><span class="name" data-name>{c.rail.close}</span></button>
		<button class="unfold" type="submit" name="trilho" value="open" data-rail-toggle aria-expanded="false" aria-keyshortcuts={RAIL_KEY} data-tip={c.rail.open} data-tip-keys={RAIL_KEY}><Icon name="unfold" size={18} /><span class="name" data-name>{c.rail.open}</span></button>
	</form>
</aside>

<style>
	.rail {
		container: rail / inline-size;
		position: sticky;
		top: 0;
		z-index: 21;
		display: flex;
		flex-direction: column;
		width: var(--rail-width);
		height: calc(100vh - var(--line-height));
		padding: 0 10px 8px;
		overflow: hidden auto;
		scrollbar-width: none;
		border-right: 1px solid var(--frame-edge);
		background: var(--plane-sunk);
	}
	.brand,
	nav a,
	button {
		position: relative;
		flex: none;
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		/* The frame's edge is part of the width: the icon stays centred in the compact menu. */
		height: 36px;
		padding: 0 0 0 9px;
		border: 0;
		border-radius: 9px;
		background: none;
		color: var(--ink-2);
		font: inherit;
		font-weight: 450;
		text-align: left;
		text-decoration: none;
		white-space: nowrap;
		cursor: pointer;
	}
	.brand {
		height: var(--bar-height);
		margin-bottom: 8px;
		color: var(--ink-1);
		font-size: 15px;
		font-weight: 650;
		letter-spacing: -0.02em;
	}
	.brand .mark {
		flex: none;
		width: 18px;
		height: 18px;
		border-radius: 5.5px;
		box-shadow: none;
	}
	.brand small {
		font-size: 12px;
		font-weight: 450;
		letter-spacing: var(--tracking-ui);
		color: var(--ink-3);
	}
	nav {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.first {
		margin-top: 14px;
	}
	nav a > :global(svg),
	button > :global(svg) {
		flex: none;
	}
	nav a:hover,
	button:hover {
		background: var(--tint-hover);
		color: var(--ink-1);
	}
	nav a[aria-current] {
		background: var(--accent-soft);
		color: var(--ink-1);
		font-weight: 600;
	}
	nav a[aria-current] > :global(svg) {
		color: var(--accent);
	}
	a:focus-visible,
	button:focus-visible {
		border-radius: 9px;
		box-shadow: inset 0 0 0 2px var(--accent);
	}
	kbd {
		display: none;
		margin: 0 9px 0 auto;
	}
	nav:focus-within kbd {
		display: inline;
	}
	form {
		margin-top: auto;
		padding-top: 8px;
	}
	button {
		color: var(--ink-3);
	}
	.unfold {
		display: none;
	}
	@container rail (max-width: 100px) {
		.name {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}
		nav a :global(.waiting) {
			position: absolute;
			top: 1px;
			right: 0;
			margin: 0;
		}
		nav:focus-within kbd,
		.fold {
			display: none;
		}
		.unfold {
			display: flex;
		}
	}
	@media (max-width: 899px) {
		.rail {
			display: none;
		}
	}
</style>
