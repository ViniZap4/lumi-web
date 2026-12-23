<script lang="ts">
	// Where you are and on what: the organization, the pages of the area, the search, the server, the theme, the account.
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import Appearance from './Appearance.svelte';
	import BarMenu from './BarMenu.svelte';
	import Disc from './Disc.svelte';
	import Icon from './Icon.svelte';
	import Waiting from './Waiting.svelte';
	import { daysUntil } from '#lib/format.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import type { LanguagePref } from '#lib/i18n/locale.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import { parentPath } from '#lib/keys/dom.ts';
	import { type Features, type ServerState, areaOf, currentItem, tabsOf } from '#lib/nav.ts';
	import type { ThemeChoice } from '#lib/theme.ts';
	import { ui } from '#lib/ui.svelte.ts';

	type Account = { id: string | null; name: string; expiresAt: number; kind: string; username: string | null; displayName: string | null };
	type Props = {
		/** The organization's name; null on a server without one. */
		org: string | null;
		features: Features;
		/** Null while it does not answer. */
		server: ServerState | null;
		theme: ThemeChoice;
		langPref: LanguagePref;
		token: Account | null;
	};
	let { org, features, server, theme, langPref, token }: Props = $props();

	const i = i18n();
	const t = $derived(i.t);
	const c = $derived(i.t.common);
	const f = $derived(i.f);
	const area = $derived(areaOf(page.url.pathname));
	const current = $derived(currentItem(page.url.pathname));
	const pages = $derived(tabsOf(page.url.pathname, features));
	/** A page opened from a list: on a phone its way back is enough. */
	const deep = $derived(parentPath(page.url.pathname) !== null);
	const days = $derived(token ? daysUntil(new Date(token.expiresAt).toISOString()) : 0);
	const ending = $derived(token?.kind === 'token' && days < 7);
	const who = $derived(token ? (token.displayName ?? token.username ?? token.name) : '');
	const state = $derived(server ? c.server.on : c.server.silent);
	const host = $derived(page.url.host);

	function openAppearance(e: MouseEvent, close: () => void) {
		const box = document.querySelector<HTMLDetailsElement>('#settings');
		// A new tab gets the page.
		if (!box || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
		e.preventDefault();
		close();
		box.open = true;
		box.querySelector<HTMLElement>('select')?.focus();
	}
	function openKeys(close: () => void) {
		close();
		ui.help = true;
	}
</script>

<header class="bar" data-frame>
	<div class="where">
		<span class="mark" aria-hidden="true"></span>
		<!-- One organization: a name, not a switch. -->
		<p class="org">{org ?? host}</p>
		{#if area}
			<span class="cut" aria-hidden="true"></span>
			{#if pages.length > 1}
				<nav class="pages" class:deep aria-label={t.nav.sections[area.id]}>
					{#each pages as p (p.href)}
						<a href={p.href} aria-current={current?.href === p.href ? 'page' : undefined} aria-keyshortcuts={p.key ? `g ${p.key}` : undefined}>{t.nav.items[p.id]}{#if p.id === 'requests' && page.data.requests > 0}<Waiting n={page.data.requests} />{/if}</a>
					{/each}
				</nav>
			{:else}
				<p class="pages one">{t.nav.sections[area.id]}</p>
			{/if}
		{/if}
	</div>
	<button class="find" type="button" aria-label={c.a11y.commands} aria-haspopup="dialog" data-tip={c.a11y.commands} data-tip-keys="Space Space" onclick={() => (ui.palette = true)}>
		<Icon name="search" /><span class="wide" data-name>{c.a11y.commands}</span><kbd class="wide" aria-hidden="true">Space Space</kbd>
	</button>
	<div class="tools">
		<div class="server">
			<BarMenu label="{c.server.title} {host}: {state}" tip="{host}, {state}">
				{#snippet face()}<i class="state" class:silent={!server} aria-hidden="true"></i><span class="wide mono" data-name>{host}</span>{/snippet}
				{#snippet children()}
					<dl class="facts">
						<dt>{c.server.state}</dt>
						<dd>{state}</dd>
						{#if server}
							<dt>{c.server.up}</dt>
							<dd>{f.formatDuration(server.at - Date.parse(server.startedAt))}</dd>
							<dt>{c.server.db}</dt>
							<dd>{f.formatMs(server.dbLatencyMs)}</dd>
							<dt>{c.server.version}</dt>
							<dd class="mono">{server.version}</dd>
						{/if}
					</dl>
				{/snippet}
			</BarMenu>
		</div>
		<div class="theme">
			<BarMenu id="settings" label={c.appearance.open} tip={c.appearance.open} tipKeys="," back="#account > summary">
				{#snippet face()}<Icon name="tune" size={18} />{/snippet}
				{#snippet children()}<Appearance {theme} {langPref} />{/snippet}
			</BarMenu>
		</div>
		{#if token}
			<BarMenu id="account" label={fmt(c.account.open, { name: who })} tip={who}>
				{#snippet face()}
					<span class="wide" class:warn={ending} data-name>{who}</span><span class="narrow">{#if token.kind === 'token'}<Disc icon="key" tone={ending ? 'warn' : undefined} />{:else}<Disc name={who} />{/if}</span><span class="wide"><Icon name="chevronDown" size={12} /></span>
				{/snippet}
				{#snippet children(close)}
					<p class="who">
						<strong>{who}</strong>{#if token.username && token.displayName}{' '}<span class="mono">@{token.username}</span>{/if}<br />
						{#if token.kind === 'token'}<span class:warn={ending}>{fmt(c.time.tokenExpires, { days: f.plural(c.time.days, days) })}</span>{:else}{fmt(c.time.sessionUntil, { time: f.formatShortClock(token.expiresAt) })}{/if}
					</p>
					{#if token.id}<a data-item href="/usuarios/{token.id}"><Icon name="user" />{c.account.mine}</a>{/if}
					<!-- On a phone the menu of the theme has no button of its own: without the script this is a page. -->
					<a data-item href="/aparencia" onclick={(e) => openAppearance(e, close)}><Icon name="tune" />{c.appearance.open}<kbd aria-hidden="true">,</kbd></a>
					<button data-item type="button" onclick={() => openKeys(close)}><Icon name="help" />{c.account.keys}<kbd aria-hidden="true">?</kbd></button>
					<form method="POST" action="/sair" use:enhance>
						<button data-item type="submit"><Icon name="exit" />{c.action.logoutTitle}</button>
					</form>
				{/snippet}
			</BarMenu>
		{/if}
	</div>
</header>

<style>
	.bar {
		position: sticky;
		top: 0;
		z-index: 20;
		display: grid;
		grid-template-columns: minmax(max-content, 1fr) minmax(0, 320px) minmax(max-content, 1fr);
		align-items: center;
		gap: 16px;
		height: var(--bar-height);
		padding: 0 12px 0 16px;
		border-bottom: 1px solid var(--frame-edge);
		background: var(--plane-sunk);
	}
	.where {
		display: flex;
		align-items: center;
		align-self: stretch;
		min-width: 0;
	}
	.mark {
		display: none;
		width: 16px;
		height: 16px;
		box-shadow: none;
	}
	.org {
		flex: 0 1 auto;
		max-width: 200px;
		margin: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: 620;
		color: var(--ink-1);
	}
	.cut {
		flex: none;
		width: 1px;
		height: 20px;
		margin: 0 7px 0 16px;
		background: var(--hairline-soft);
	}
	.pages {
		display: flex;
		align-self: stretch;
		align-items: center;
		min-width: 0;
		margin: 0;
		overflow-x: auto;
		scrollbar-width: none;
	}
	.pages a {
		position: relative;
		display: flex;
		align-items: center;
		height: 32px;
		padding: 0 10px;
		border-radius: var(--radius);
		color: var(--ink-3);
		text-decoration: none;
		white-space: nowrap;
	}
	.pages.one {
		padding-left: 10px;
		color: var(--ink-1);
		font-weight: 600;
	}
	.pages a:hover {
		color: var(--ink-1);
	}
	.pages a[aria-current] {
		color: var(--ink-1);
		font-weight: 600;
	}
	.pages a[aria-current]::after {
		content: '';
		position: absolute;
		inset: auto 10px 0;
		height: 2px;
		border-radius: 2px;
		background: var(--ink-3);
	}
	.pages a:focus-visible {
		box-shadow: inset 0 0 0 2px var(--accent);
	}
	.find {
		display: flex;
		align-items: center;
		gap: 9px;
		width: 100%;
		min-width: 32px;
		height: 32px;
		padding: 0 9px 0 11px;
		border: 1px solid transparent;
		border-radius: var(--radius);
		background: var(--field-quiet);
		color: var(--ink-3);
		font: inherit;
		white-space: nowrap;
		cursor: pointer;
	}
	.find:hover {
		color: var(--ink-1);
	}
	.find kbd {
		margin-left: auto;
	}
	.tools {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 4px;
	}
	.server .mono {
		font-size: 12px;
	}
	.state {
		flex: none;
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--color-success);
	}
	.state.silent {
		width: 8px;
		height: 8px;
		background: none;
		box-shadow: inset 0 0 0 2px var(--color-warning);
	}
	.narrow {
		display: none;
	}
	.facts {
		gap: 0.35rem 1.25rem;
	}
	.who {
		margin: 0 2px 8px;
		font-size: 12px;
		color: var(--ink-3);
	}
	.who strong {
		color: var(--ink-1);
	}
	.warn {
		color: var(--color-warning);
	}
	@media (max-width: 1279px) {
		.bar {
			grid-template-columns: minmax(0, 1fr) auto auto;
			gap: 4px;
		}
		.wide {
			display: none;
		}
		.narrow {
			display: grid;
		}
		.find {
			justify-content: center;
			padding: 0;
			background: none;
		}
	}
	/* Two lines: the organization, the search and the account, then the pages of the area. */
	@media (max-width: 899px) {
		.bar {
			height: auto;
			padding: 3px 4px 3px 14px;
			gap: 0;
		}
		.where {
			display: contents;
		}
		.mark {
			display: block;
			position: absolute;
			top: 15px;
			left: 14px;
		}
		.org {
			max-width: none;
			padding-left: 24px;
			font-size: 15px;
		}
		.pages {
			grid-area: 2 / 1 / 3 / -1;
			height: 38px;
			margin-left: -10px;
		}
		.cut,
		.pages:is(.one, .deep),
		.server,
		/* The account menu opens it: only its button goes. */
		.theme :global(summary) {
			display: none;
		}
		.find {
			width: 40px;
			height: 40px;
		}
		.tools {
			height: 40px;
			gap: 0;
		}
	}
</style>
