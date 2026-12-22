<script lang="ts">
	import { enhance } from '$app/forms';
	import { afterNavigate } from '$app/navigation';
	import { navigating as pending, page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	import KeyLayer from '#lib/components/KeyLayer.svelte';
	import LoadingState from '#lib/components/LoadingState.svelte';
	import Toaster from '#lib/components/Toaster.svelte';
	import { daysUntil } from '#lib/format.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { LANGUAGE_PREFS, type LanguagePref } from '#lib/i18n/locale.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import { type NavItem, SECTIONS, areaOf, currentItem, shown, tabsOf } from '#lib/nav.ts';
	import { THEMES, type ThemeChoice } from '#lib/theme.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	const i = i18n();
	const t = $derived(i.t);
	const c = $derived(i.t.common);
	const f = $derived(i.f);

	const days = $derived(data.token ? daysUntil(new Date(data.token.expiresAt).toISOString()) : 0);
	let drawer: HTMLDialogElement | undefined = $state();
	// svelte-ignore state_referenced_locally
	let theme = $state<ThemeChoice>(data.theme);
	const themeLabel = (v: ThemeChoice) => (v === 'auto' || v === 'light' || v === 'dark' ? c.theme[v] : v);
	const langLabel = (v: LanguagePref) => (v === 'pt-BR' ? c.language.ptBR : v === 'en' ? c.language.en : c.language.auto);

	const current = $derived(currentItem(page.url.pathname));
	const area = $derived(areaOf(page.url.pathname));
	const tabs = $derived(tabsOf(page.url.pathname, data.features));

	afterNavigate(() => drawer?.close());
</script>

<a class="skip" href="#conteudo">{c.a11y.skip}</a>

{#snippet brand()}
	<a class="brand" href="/"><span class="logo" aria-hidden="true"></span>{c.brand.name} {c.brand.tagline}</a>
{/snippet}

{#snippet pages(items: readonly NavItem[])}
	{#each items as item (item.href)}
		<a
			href={item.href}
			aria-current={current?.href === item.href ? 'page' : undefined}
			aria-keyshortcuts={item.key ? `g ${item.key}` : undefined}>{t.nav.items[item.id]}</a
		>
	{/each}
{/snippet}

{#snippet foot(at: string)}
	<div class="foot">
		<form
			method="POST"
			action="/tema"
			class="pick"
			use:enhance={({ formData }) => {
				const chosen = formData.get('tema');
				if (typeof chosen === 'string' && (THEMES as readonly string[]).includes(chosen)) {
					theme = chosen as ThemeChoice;
					document.documentElement.dataset.theme = chosen;
				}
				// The cookie is set; staying on the page is the point.
				return async () => {};
			}}
		>
			<input type="hidden" name="voltar" value={page.url.pathname} />
			<label class="sr-only" for="{at}-theme-pick">{c.theme.title}</label>
			<select id="{at}-theme-pick" name="tema" value={theme} onchange={(e) => e.currentTarget.form?.requestSubmit()}>
				{#each THEMES as v (v)}
					<option value={v} selected={theme === v}>{themeLabel(v)}</option>
				{/each}
			</select>
			<button class="sr-only" type="submit">{c.theme.title}</button>
		</form>
		<form method="POST" action="/idioma" class="pick" use:enhance={() => async ({ update }) => update({ reset: false })}>
			<input type="hidden" name="voltar" value={page.url.pathname} />
			<label class="sr-only" for="{at}-lang-pick">{c.language.title}</label>
			<select id="{at}-lang-pick" name="idioma" onchange={(e) => e.currentTarget.form?.requestSubmit()}>
				{#each LANGUAGE_PREFS as v (v)}
					<option value={v} selected={data.langPref === v}>{langLabel(v)}</option>
				{/each}
			</select>
			<button class="sr-only" type="submit">{c.language.title}</button>
		</form>
		{#if data.token}
			<div class="account">
				{#if data.token.kind === 'session' && data.token.username}
					<span class="who" title={data.token.username}>@{data.token.username}</span>
					<small>{fmt(c.time.sessionUntil, { time: f.formatShortClock(data.token.expiresAt) })}</small>
				{:else}
					<span class="who" title={data.token.name}>{data.token.name}</span>
					<small class:warn={days < 7}>{fmt(c.time.tokenExpires, { days: f.plural(c.time.days, days) })}</small>
				{/if}
				<form method="POST" action="/sair" use:enhance>
					<button class="logout" type="submit" title={c.action.logoutTitle}>{c.action.logout}</button>
				</form>
			</div>
		{/if}
	</div>
{/snippet}

<div class="shell">
	<aside class="rail">
		{@render brand()}
		<nav aria-label={c.a11y.sections} class="nav">
			{#each SECTIONS as s (s.id)}
				<a
					href={s.items[0].href}
					aria-current={area?.id !== s.id ? undefined : page.url.pathname === s.items[0].href ? 'page' : 'true'}
					aria-keyshortcuts={s.items[0].key ? `g ${s.items[0].key}` : undefined}
				>
					{t.nav.sections[s.id]}{#if s.items[0].key}<kbd aria-hidden="true">g {s.items[0].key}</kbd>{/if}
				</a>
			{/each}
		</nav>
		{@render foot('rail')}
	</aside>

	<header class="topbar">
		<button class="btn ghost" type="button" aria-haspopup="dialog" onclick={() => drawer?.showModal()}>
			<Icon name="menu" size={18} />
			<span class="sr-only">{c.a11y.openMenu}</span>
		</button>
		<strong>{area ? t.nav.sections[area.id] : c.brand.name}</strong>
	</header>

	<main id="conteudo" tabindex="-1">
		{#if tabs.length > 1}
			<nav class="tabs" aria-label={area ? t.nav.sections[area.id] : undefined}>{@render pages(tabs)}</nav>
		{/if}
		{#if pending.to}
			<LoadingState />
		{:else}
			{#key page.url.pathname}
				<div class="enter">{@render children()}</div>
			{/key}
		{/if}
	</main>
</div>

<dialog bind:this={drawer} class="drawer" aria-label={c.a11y.menu}>
	<div class="drawer-head">
		{@render brand()}
		<button class="btn ghost" type="button" onclick={() => drawer?.close()}>
			<Icon name="x" size={18} />
			<span class="sr-only">{c.a11y.closeMenu}</span>
		</button>
	</div>
	<nav aria-label={c.a11y.sections} class="nav all">
		{#each SECTIONS as s (s.id)}
			{@const items = s.items.filter((n) => shown(n, data.features))}
			<div class="group">
				{#if items.length > 1}<p>{t.nav.sections[s.id]}</p>{/if}
				{@render pages(items)}
			</div>
		{/each}
	</nav>
	{@render foot('drawer')}
</dialog>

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
		color: var(--color-on-primary);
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
		height: 100vh;
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 14px 10px 12px;
		border-right: 1px solid var(--color-separator);
		background: var(--color-surface);
		overflow-y: auto;
	}
	.topbar {
		display: none;
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 4px 8px;
		color: var(--color-text);
		font-weight: 640;
		text-decoration: none;
	}
	.logo {
		flex: none;
		width: 8px;
		height: 14px;
		border-radius: 2px;
		background: linear-gradient(var(--color-primary), var(--color-secondary));
	}
	.nav,
	.group {
		display: flex;
		flex-direction: column;
	}
	.nav a {
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: 30px;
		padding: 0 10px;
		border-radius: 4px;
		color: var(--color-text-dim);
		text-decoration: none;
	}
	.nav a:hover {
		background: var(--color-selected-bg);
		color: var(--color-text);
	}
	.nav a[aria-current] {
		color: var(--color-text);
		font-weight: 620;
	}
	.nav kbd {
		border: 0;
		background: none;
		font-size: 11px;
		font-weight: 400;
		color: var(--color-text-dim);
		opacity: 0;
	}
	.nav a:hover kbd,
	.nav a:focus-visible kbd {
		opacity: 1;
	}
	.all {
		gap: 10px;
	}
	.all a {
		min-height: 38px;
	}
	.group p {
		margin: 0;
		padding: 4px 10px 2px;
		font-size: 12px;
		color: var(--color-text-dim);
	}
	.foot {
		margin-top: auto;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.pick select {
		width: 100%;
		min-height: 28px;
		padding: 0 6px;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-text-dim);
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}
	.pick select:hover {
		border-color: var(--color-border);
		color: var(--color-text);
	}
	.pick select:focus-visible {
		outline: none;
		box-shadow: var(--focus-ring);
	}
	.account {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: baseline;
		gap: 0 8px;
		padding: 8px 8px 0;
		min-width: 0;
		font-size: 12px;
	}
	.who {
		min-width: 3ch;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.account small {
		order: 1;
		width: 100%;
		white-space: nowrap;
		font-size: 11px;
		color: var(--color-text-dim);
	}
	.account small.warn {
		color: var(--color-warning);
	}
	.logout {
		white-space: nowrap;
		padding: 0;
		border: 0;
		background: none;
		color: var(--color-primary);
		font: inherit;
		cursor: pointer;
	}
	.logout:hover {
		text-decoration: underline;
	}
	main {
		min-width: 0;
		width: 100%;
		max-width: 990px;
		padding: 10px 30px 5rem 40px;
	}
	main:focus {
		outline: none;
		box-shadow: none;
	}
	.tabs {
		display: flex;
		gap: 2px;
		margin: 0 0 1.4rem -10px;
		overflow-x: auto;
		scrollbar-width: none;
	}
	.tabs a {
		padding: 5px 10px;
		border-radius: var(--radius-sm);
		color: var(--color-text-dim);
		text-decoration: none;
		white-space: nowrap;
	}
	.tabs a:hover {
		color: var(--color-text);
	}
	.tabs a[aria-current] {
		background: var(--color-surface-2);
		color: var(--color-text);
		font-weight: 550;
	}
	.tabs a:focus-visible {
		box-shadow: inset 0 0 0 2px var(--color-accent);
	}
	main > .enter:first-child {
		padding-top: 1rem;
	}
	.enter {
		animation: enter 180ms ease-out both;
	}
	@keyframes enter {
		from {
			opacity: 0;
			transform: translateY(4px);
		}
	}
	.drawer {
		margin: 0;
		width: min(16rem, 86vw);
		height: 100dvh;
		max-height: none;
		padding: 1rem 0.85rem;
		border: 0;
		border-right: 1px solid var(--color-border);
		background: var(--color-surface);
		color: var(--color-text);
		flex-direction: column;
		gap: 1.25rem;
	}
	.drawer[open] {
		display: flex;
		animation: drawer 180ms ease-out;
	}
	.drawer::backdrop {
		background: rgb(0 0 0 / 0.5);
	}
	.drawer-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	@keyframes drawer {
		from {
			transform: translateX(-100%);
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
			gap: 6px;
			padding: 5px 8px;
			border-bottom: 1px solid var(--color-separator);
			background: color-mix(in srgb, var(--color-surface) 92%, transparent);
			backdrop-filter: blur(8px);
		}
		main {
			padding: 8px 10px 5rem;
		}
		.tabs {
			margin: 0 0 1rem;
		}
	}
</style>
