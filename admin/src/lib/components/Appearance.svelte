<script lang="ts">
	// Theme and language, in the menu of the top bar.
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { LANGUAGE_PREFS, type LanguagePref } from '#lib/i18n/locale.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import { NAMED, type ThemeChoice, themeOf } from '#lib/theme.ts';

	type Props = { theme: ThemeChoice; langPref: LanguagePref };
	let { theme: stored, langPref }: Props = $props();

	const i = i18n();
	const c = $derived(i.t.common);
	const uid = $props.id();
	// svelte-ignore state_referenced_locally
	let theme = $state(stored);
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
</script>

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

<style>
	label {
		display: block;
		margin-bottom: 4px;
		font-size: 12px;
		font-weight: 560;
		color: var(--ink-2);
	}
	.btn {
		margin-top: 6px;
	}
	form + form {
		margin-top: 12px;
	}
</style>
