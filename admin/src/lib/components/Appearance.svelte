<script lang="ts">
	import type { Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { daysUntil } from '#lib/format.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { LANGUAGE_PREFS, type LanguagePref } from '#lib/i18n/locale.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import { NAMED, type ThemeChoice, themeOf } from '#lib/theme.ts';

	type Account = { name: string; expiresAt: number; kind: string; username: string | null; displayName: string | null };
	type Props = {
		theme: ThemeChoice;
		langPref: LanguagePref;
		token: Account | null;
		/** What the button shows. */
		children: Snippet;
		/** Where the panel goes from the button. */
		at?: 'up' | 'down';
	};
	let { theme = $bindable(), langPref, token, children, at = 'up' }: Props = $props();

	const i = i18n();
	const c = $derived(i.t.common);
	const uid = $props.id();
	let box: HTMLDetailsElement | undefined = $state();
	const days = $derived(token ? daysUntil(new Date(token.expiresAt).toISOString()) : 0);
	const themeName = (t: { pt: string; en: string }) => (i.locale === 'en' ? t.en : t.pt);
	const langLabel = (v: LanguagePref) => (v === 'pt-BR' ? c.language.ptBR : v === 'en' ? c.language.en : c.language.auto);

	/** The colours come from the server, one theme at a time; a slow answer never replaces a later choice. */
	let wanted = '';
	async function paint(choice: ThemeChoice) {
		wanted = choice;
		// An ended session answers with the sign-in page, and the network may fail: the colours then stay as they are.
		const css = await fetch(`/tema/${choice}`).then((r) => (r.ok && !r.redirected && r.headers.get('content-type')?.startsWith('text/css') ? r.text() : null), () => null).catch(() => null);
		const style = document.getElementById('lumi-theme');
		if (css === null || !style || wanted !== choice) return;
		style.textContent = css;
		document.documentElement.dataset.theme = choice;
	}
	function close(back: boolean) {
		if (!box?.open) return;
		box.open = false;
		if (back) box.querySelector('summary')?.focus();
	}
	function onkeydown(e: KeyboardEvent) {
		if (e.key !== 'Escape' || !box?.open) return;
		e.preventDefault();
		e.stopPropagation();
		close(true);
	}
</script>

<svelte:window onpointerdown={(e) => box && !box.contains(e.target as Node) && close(false)} />

<!-- A disclosure, not a menu: it opens and works without JavaScript. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<details bind:this={box} class="look {at}" name="{uid}-look" {onkeydown} onfocusout={(e) => e.relatedTarget && !box?.contains(e.relatedTarget as Node) && close(false)}>
	<summary aria-label={c.appearance.open} title={c.appearance.open}>{@render children()}</summary>
	<div class="pop">
		{#if token}
			<p class="account">
				{#if token.username}
					{#if token.displayName}<strong>{token.displayName}</strong>{' '}{/if}<span class="mono">@{token.username}</span><br />{fmt(c.time.sessionUntil, { time: i.f.formatShortClock(token.expiresAt) })}
				{:else}
					<strong>{token.name}</strong><br /><span class:warn={days < 7}>{fmt(c.time.tokenExpires, { days: i.f.plural(c.time.days, days) })}</span>
				{/if}
			</p>
		{/if}
		<form
			method="POST"
			action="/tema"
			use:enhance={({ formData }) => {
				const chosen = formData.get('tema');
				theme = themeOf(typeof chosen === 'string' ? chosen : null);
				void paint(theme);
				// The cookie is set; staying on the page is the point.
				return async () => {};
			}}
		>
			<input type="hidden" name="voltar" value={page.url.pathname} />
			<label for="{uid}-theme">{c.theme.title}</label>
			<select id="{uid}-theme" name="tema" value={theme} onchange={(e) => e.currentTarget.form?.requestSubmit()}>
				<option value="auto" selected={theme === 'auto'}>{c.theme.auto}</option>
				<option value="light" selected={theme === 'light'}>{c.theme.light}</option>
				<option value="dark" selected={theme === 'dark'}>{c.theme.dark}</option>
				<optgroup label={c.theme.darks}>
					{#each NAMED.dark as v (v.id)}<option value={v.id} selected={theme === v.id}>{themeName(v)}</option>{/each}
				</optgroup>
				<optgroup label={c.theme.lights}>
					{#each NAMED.light as v (v.id)}<option value={v.id} selected={theme === v.id}>{themeName(v)}</option>{/each}
				</optgroup>
			</select>
			<noscript><button class="btn small" type="submit">{c.action.apply}</button></noscript>
		</form>
		<form method="POST" action="/idioma" use:enhance={() => async ({ update }) => update({ reset: false })}>
			<input type="hidden" name="voltar" value={page.url.pathname} />
			<label for="{uid}-lang">{c.language.title}</label>
			<select id="{uid}-lang" name="idioma" onchange={(e) => e.currentTarget.form?.requestSubmit()}>
				{#each LANGUAGE_PREFS as v (v)}
					<option value={v} selected={langPref === v}>{langLabel(v)}</option>
				{/each}
			</select>
			<noscript><button class="btn small" type="submit">{c.action.apply}</button></noscript>
		</form>
		{#if token}
			<form method="POST" action="/sair" use:enhance>
				<button class="btn" type="submit">{c.action.logoutTitle}</button>
			</form>
		{/if}
	</div>
</details>

<style>
	.look {
		position: relative;
	}
	summary {
		list-style: none;
		cursor: pointer;
		border-radius: var(--radius);
	}
	summary::-webkit-details-marker {
		display: none;
	}
	summary:hover,
	.look[open] > summary {
		background: var(--tint-hover);
	}
	.pop {
		position: absolute;
		z-index: 40;
		width: 264px;
		padding: 12px;
		border-radius: var(--radius-lg);
		background: var(--plane-read);
		box-shadow: var(--elev-3);
	}
	.up > .pop {
		left: 0;
		bottom: calc(100% + 6px);
	}
	.down > .pop {
		right: 0;
		top: calc(100% + 6px);
	}
	.look[open] > .pop {
		animation: grow var(--spring-gentle-ms) var(--spring-gentle);
	}
	@keyframes grow {
		from {
			opacity: 0;
			transform: translateY(6px) scale(0.98);
		}
	}
	.account {
		margin: 0 0 12px;
		font-size: 12px;
		color: var(--ink-3);
	}
	.account strong {
		font-weight: 600;
		color: var(--ink-1);
	}
	.warn {
		color: var(--color-warning);
	}
	label {
		display: block;
		margin-bottom: 4px;
		font-size: 12px;
		font-weight: 560;
		color: var(--ink-2);
	}
	form {
		margin-bottom: 12px;
	}
	form:last-child {
		margin: 0;
	}
</style>
