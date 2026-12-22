<script lang="ts">
	import { navigating as pending, page } from '$app/state';
	import Appearance from '#lib/components/Appearance.svelte';
	import Disc from '#lib/components/Disc.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import KeyLayer from '#lib/components/KeyLayer.svelte';
	import LoadingState from '#lib/components/LoadingState.svelte';
	import Toaster from '#lib/components/Toaster.svelte';
	import { daysUntil } from '#lib/format.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import { SECTIONS, type NavSection, areaOf, currentItem, tabsOf } from '#lib/nav.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	const i = i18n();
	const t = $derived(i.t);
	const c = $derived(i.t.common);
	const f = $derived(i.f);

	const days = $derived(data.token ? daysUntil(new Date(data.token.expiresAt).toISOString()) : 0);
	// svelte-ignore state_referenced_locally
	let theme = $state(data.theme);

	const current = $derived(currentItem(page.url.pathname));
	const area = $derived(areaOf(page.url.pathname));
	const tabs = $derived(tabsOf(page.url.pathname, data.features));
	const who = $derived(data.token ? (data.token.displayName ?? data.token.username ?? data.token.name) : '');
	const here = (s: NavSection) => (area?.id !== s.id ? undefined : page.url.pathname === s.items[0].href ? 'page' : 'true');
</script>

<a class="skip" href="#conteudo">{c.a11y.skip}</a>

<div class="shell">
	<aside class="rail">
		<a class="brand" href="/"><span class="mark" aria-hidden="true"></span><span>{c.brand.name} <small>{c.brand.tagline}</small></span></a>
		<p class="host" title={page.url.host}>{page.url.host}</p>
		<nav aria-label={c.a11y.sections} class="nav">
			{#each SECTIONS as s (s.id)}
				<a href={s.items[0].href} aria-current={here(s)} aria-keyshortcuts={s.items[0].key ? `g ${s.items[0].key}` : undefined}>
					<Icon name={s.icon} />{t.nav.sections[s.id]}{#if s.items[0].key}<kbd aria-hidden="true">g {s.items[0].key}</kbd>{/if}
				</a>
			{/each}
		</nav>
		<div class="me">
			<Appearance bind:theme langPref={data.langPref} token={data.token}>
				<span class="who">
					{#if data.token?.kind === 'token'}<Disc icon="key" />{:else}<Disc name={who} />{/if}
					<span class="names">
						<b>{who}</b>
						{#if data.token}
							<small class:warn={data.token.kind === 'token' && days < 7}>
								{data.token.kind === 'token' ? fmt(c.time.tokenExpires, { days: f.plural(c.time.days, days) }) : fmt(c.time.sessionUntil, { time: f.formatShortClock(data.token.expiresAt) })}
							</small>
						{/if}
					</span>
					<Icon name="tune" />
				</span>
			</Appearance>
		</div>
	</aside>

	<header class="topbar">
		<span class="mark" aria-hidden="true"></span>
		<strong>{area ? t.nav.sections[area.id] : c.brand.name}</strong>
		<button class="tool" type="button" aria-label={c.a11y.commands} onclick={() => (ui.palette = true)}><Icon name="search" size={18} /></button>
		<Appearance bind:theme langPref={data.langPref} token={data.token} at="down"><span class="tool"><Icon name="tune" size={18} /></span></Appearance>
	</header>

	<main id="conteudo" tabindex="-1">
		<div class="lamp" aria-hidden="true"></div>
		{#if tabs.length > 1}
			<nav class="tabs" aria-label={area ? t.nav.sections[area.id] : undefined}>
				{#each tabs as item (item.href)}
					<a href={item.href} aria-current={current?.href === item.href ? 'page' : undefined} aria-keyshortcuts={item.key ? `g ${item.key}` : undefined}>{t.nav.items[item.id]}</a>
				{/each}
			</nav>
		{/if}
		{#if pending.to}
			<LoadingState />
		{:else}
			{#key page.url.pathname}
				<div class="enter">{@render children()}</div>
			{/key}
		{/if}
	</main>

	<nav class="bottom" aria-label={c.a11y.sections}>
		{#each SECTIONS as s (s.id)}
			<a href={s.items[0].href} aria-current={here(s)}><Icon name={s.icon} size={18} /><span>{t.nav.sections[s.id]}</span></a>
		{/each}
	</nav>
</div>

<Toaster />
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
	.shell {
		display: grid;
		grid-template-columns: var(--sidebar-width) minmax(0, 1fr);
		min-height: 100vh;
	}
	.rail {
		position: sticky;
		top: 0;
		z-index: 20;
		height: calc(100vh - var(--line-height));
		display: flex;
		flex-direction: column;
		padding: 14px 10px 10px;
		border-right: 1px solid var(--hairline-soft);
		background: var(--plane-sunk);
	}
	.topbar,
	.bottom {
		display: none;
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 9px;
		padding: 2px 8px 0;
		border-radius: var(--radius-sm);
		color: var(--ink-1);
		font-size: 15px;
		font-weight: 650;
		letter-spacing: -0.02em;
		text-decoration: none;
	}
	.brand small {
		font-size: 12px;
		font-weight: 450;
		letter-spacing: var(--tracking-ui);
		color: var(--ink-3);
	}
	.rail .mark {
		width: 15px;
		height: 15px;
		border-radius: 4.5px;
	}
	.host {
		margin: 2px 0 18px;
		padding: 0 8px 0 32px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font: 11px/1.5 var(--font-mono);
		letter-spacing: 0;
		color: var(--ink-3);
	}
	.nav {
		display: flex;
		flex-direction: column;
		gap: 1px;
	}
	.nav a {
		display: flex;
		align-items: center;
		gap: 10px;
		height: 32px;
		padding: 0 9px;
		border-radius: 7px;
		color: var(--ink-2);
		font-weight: 450;
		text-decoration: none;
	}
	.nav a > :global(svg) {
		color: var(--ink-3);
	}
	.nav a:hover {
		background: var(--tint-hover);
	}
	.nav a[aria-current] {
		color: var(--ink-1);
		font-weight: 600;
	}
	.nav a[aria-current] > :global(svg) {
		color: var(--accent);
	}
	.nav a:focus-visible {
		background: var(--lamp);
		box-shadow: var(--lamp-edge);
	}
	.nav kbd {
		margin-left: auto;
		opacity: 0;
	}
	.nav a:hover kbd,
	.nav:focus-within kbd {
		opacity: 1;
	}
	.me {
		margin-top: auto;
	}
	.who {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 8px;
		min-width: 0;
	}
	.who > :global(svg) {
		margin-left: auto;
		color: var(--ink-3);
	}
	.names {
		min-width: 0;
		line-height: 1.3;
	}
	.names b,
	.names small {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.names b {
		font-weight: 550;
	}
	.names small {
		font-size: 11px;
		color: var(--ink-3);
	}
	.names small.warn {
		color: var(--color-warning);
	}
	main {
		position: relative;
		isolation: isolate;
		min-width: 0;
		width: 100%;
		max-width: 904px;
		margin: 0 auto;
		padding: 22px 32px calc(var(--line-height) + 48px);
	}
	main:focus {
		outline: none;
		box-shadow: none;
	}
	.lamp {
		position: absolute;
		z-index: -1;
		top: 0;
		left: 0;
		border-radius: var(--radius);
		background: var(--lamp);
		box-shadow: inset 0 0 0 1px var(--accent-wash);
		pointer-events: none;
		visibility: hidden;
	}
	.lamp:global([data-on]) {
		visibility: visible;
	}
	.lamp:global([data-on='glide']) {
		transition: transform var(--spring-glide-ms) var(--spring-glide);
	}
	.lamp::before {
		content: '';
		position: absolute;
		inset: 7px auto 7px 0;
		width: 2.5px;
		border-radius: 2px;
		background: var(--accent);
		box-shadow: 0 0 8px var(--accent-glow);
	}
	/* One lamp: while the keys are in the menu, the row here only keeps its place. */
	.shell:has(.nav a:focus-visible) .lamp {
		background: var(--tint-hover);
		box-shadow: none;
	}
	.shell:has(.nav a:focus-visible) .lamp::before {
		background: var(--ink-4);
		box-shadow: none;
	}
	.tabs {
		display: flex;
		gap: 2px;
		margin: 0 0 16px -9px;
		overflow-x: auto;
		scrollbar-width: none;
	}
	.tabs a {
		padding: 4px 9px;
		border-radius: 7px;
		color: var(--ink-3);
		text-decoration: none;
		white-space: nowrap;
	}
	.tabs a:hover {
		color: var(--ink-1);
	}
	.tabs a[aria-current] {
		background: var(--accent-soft);
		color: var(--ink-1);
		font-weight: 600;
	}
	.tabs a:focus-visible {
		box-shadow: inset 0 0 0 2px var(--accent);
	}
	.enter {
		animation: enter var(--spring-gentle-ms) var(--spring-gentle) both;
	}
	@keyframes enter {
		from {
			opacity: 0;
			transform: translateY(6px);
		}
	}
	@media (max-width: 899px) {
		.shell {
			grid-template-columns: minmax(0, 1fr);
			grid-template-rows: auto 1fr;
		}
		.rail {
			display: none;
		}
		.topbar {
			position: sticky;
			top: 0;
			z-index: 20;
			display: flex;
			align-items: center;
			gap: 10px;
			height: 46px;
			padding: 0 8px 0 14px;
			border-bottom: 1px solid var(--hairline-soft);
			background: var(--plane-sunk);
			font-size: 15px;
		}
		.topbar strong {
			flex: 1;
			font-weight: 620;
		}
		.tool {
			display: grid;
			place-items: center;
			width: 40px;
			height: 40px;
			padding: 0;
			border: 0;
			border-radius: 10px;
			background: none;
			color: var(--ink-2);
		}
		.topbar > .tool {
			margin-right: -8px;
		}
		.bottom {
			position: fixed;
			inset: auto 0 0;
			z-index: 30;
			display: grid;
			grid-template-columns: repeat(6, minmax(0, 1fr));
			height: var(--nav-height);
			border-top: 1px solid var(--hairline);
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
		.bottom a[aria-current]::before {
			content: '';
			position: absolute;
			top: -1px;
			inset-inline: 28%;
			height: 2px;
			border-radius: 2px;
			background: var(--accent);
		}
		.bottom a:focus-visible {
			box-shadow: inset 0 0 0 2px var(--accent);
		}
		main {
			padding: 14px 16px calc(var(--nav-height) + var(--line-height) + 24px);
		}
		.tabs a {
			padding: 7px 10px;
		}
	}
	@media (pointer: coarse) {
		.lamp {
			display: none;
		}
	}
</style>
