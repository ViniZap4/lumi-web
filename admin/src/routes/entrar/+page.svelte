<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	import { parts } from '#lib/i18n/slots.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.login);
	let pending = $state(false);
	// The tab is a link (?aba=), so it works without JavaScript; a failed login comes back on its own tab.
	const tab = $derived(form?.tab ?? data.tab);
	const userError = $derived(tab === 'usuario' && form?.message ? form.message : null);
	const tokenError = $derived(tab === 'token' && form?.message ? form.message : null);

	function submit() {
		pending = true;
		return async ({ update }: { update: () => Promise<void> }) => {
			pending = false;
			await update();
		};
	}
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<main class="login" data-front>
	<h1><span class="mark" aria-hidden="true"></span>lumi</h1>
	<p class="where">{#each parts(t.where) as w, n (n)}{#if 'text' in w}{w.text}{:else}<strong>{page.url.host}</strong>{/if}{/each}</p>
	{#if data.reason}
		<div class="banner info" role="status"><Icon name="info" /><p>{data.reason}</p></div>
	{/if}
	<nav class="tabs" aria-label={t.method}>
		<a href="?aba=usuario" aria-current={tab === 'usuario' ? 'page' : undefined} data-sveltekit-replacestate>{t.tabUser}</a>
		<a href="?aba=token" aria-current={tab === 'token' ? 'page' : undefined} data-sveltekit-replacestate>{t.tabToken}</a>
	</nav>
	{#if tab === 'usuario' && form && 'mfa' in form && form.mfa}
		<!-- Second factor (SPEC-ENTERPRISE §13.3): the password was right; the code finishes the sign-in. -->
		<form method="POST" action="?/mfa" use:enhance={submit}>
			<input type="hidden" name="mfa" value={form.mfa} />
			<div class="field">
				<label for="mfa-code">{t.mfa.code}</label>
				<!-- svelte-ignore a11y_autofocus -->
				<input
					id="mfa-code"
					name="code"
					type="text"
					inputmode="text"
					autocomplete="one-time-code"
					autocapitalize="off"
					spellcheck="false"
					maxlength="32"
					required
					autofocus
					aria-describedby="mfa-hint{userError ? ' login-error' : ''}"
				/>
				<span class="hint" id="mfa-hint">{t.mfa.hint}</span>
			</div>
			{#if userError}
				<p class="error" id="login-error" role="alert">{userError}</p>
			{/if}
			<button class="btn primary wide" type="submit" disabled={pending} aria-busy={pending}>
				{pending ? t.checking : t.mfa.submit}
			</button>
			<a class="hint" href="?aba=usuario">{t.mfa.restart}</a>
		</form>
	{:else if tab === 'usuario'}
		<form method="POST" action="?/usuario" use:enhance={submit}>
			<div class="field">
				<label for="username">{t.user}</label>
				<input
					id="username"
					name="username"
					type="text"
					autocomplete="username"
					spellcheck="false"
					autocapitalize="off"
					maxlength="64"
					value={form?.tab === 'usuario' ? (form.username ?? '') : ''}
					required
					aria-invalid={userError ? 'true' : undefined}
				/>
			</div>
			<div class="field">
				<label for="password">{t.password}</label>
				<input
					id="password"
					name="password"
					type="password"
					autocomplete="current-password"
					maxlength="256"
					required
					aria-describedby="password-hint{userError ? ' login-error' : ''}"
					aria-invalid={userError ? 'true' : undefined}
				/>
				<span class="hint" id="password-hint">
					{t.passwordHint}
				</span>
			</div>
			{#if userError}
				<p class="error" id="login-error" role="alert">{userError}</p>
			{/if}
			<button class="btn primary wide" type="submit" disabled={pending} aria-busy={pending}>
				{pending ? t.checking : t.submit}
			</button>
		</form>
		<details>
			<summary>{t.noEntry}</summary>
			<p>{t.noEntryBody}</p>
			<pre class="cmd">{t.grantCmd}</pre>
			<p class="hint">
				{#each parts(t.noEntryHint) as part, k (k)}{#if 'text' in part}{part.text}{:else if part.slot === 'env'}<code>LUMI_ADMIN_USERNAME</code>{:else}<code>{t.unlockCmd}</code>{/if}{/each}
			</p>
		</details>
	{:else}
		<form method="POST" action="?/token" use:enhance={submit}>
			<div class="field">
				<label for="token">{t.tokenLabel}</label>
				<input
					id="token"
					name="token"
					type="password"
					autocomplete="off"
					spellcheck="false"
					autocapitalize="off"
					placeholder="lpa_…"
					required
					aria-describedby="token-hint{tokenError ? ' token-error' : ''}"
					aria-invalid={tokenError ? 'true' : undefined}
				/>
				<span class="hint" id="token-hint">
					{t.tokenHint}
				</span>
			</div>
			{#if tokenError}
				<p class="error" id="token-error" role="alert">{tokenError}</p>
			{/if}
			<button class="btn primary wide" type="submit" disabled={pending} aria-busy={pending}>
				{pending ? t.checking : t.submit}
			</button>
		</form>
		<details>
			<summary>{t.howToken}</summary>
			<p>{t.howTokenBody}</p>
			<pre class="cmd">{t.createCmd}</pre>
			<p class="hint">
				{#each parts(t.howTokenHint) as part, k (k)}{#if 'text' in part}{part.text}{:else if part.slot === 'ttl'}<code>--ttl 7d</code>{:else if part.slot === 'list'}<code>{t.listCmd}</code>{:else}<code>{t.revokeCmd}</code>{/if}{/each}
			</p>
		</details>
	{/if}
</main>

<style>
	.login {
		display: flex;
		flex-direction: column;
		justify-content: center;
		width: min(360px, 100% - 32px);
		min-height: 100vh;
		margin: 0 auto;
		padding: 32px 0 8vh;
	}
	:global(body:has(.login)) {
		--glow-x: 50%;
	}
	h1 {
		display: flex;
		align-items: center;
		gap: 10px;
		margin: 0 0 10px;
		font-size: 24px;
		font-weight: 650;
		letter-spacing: -0.035em;
	}
	.mark {
		width: 19px;
		height: 19px;
		border-radius: 6px;
	}
	.where {
		margin: 0 0 22px;
		color: var(--ink-2);
	}
	.where strong {
		font-weight: 560;
		color: var(--ink-1);
		overflow-wrap: anywhere;
	}
	.tabs {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 2px;
		margin-bottom: 20px;
		padding: 2px;
		border-radius: 10px;
		background: var(--plane-sunk);
		box-shadow: inset 0 0 0 1px var(--hairline);
	}
	.tabs a {
		padding: 6px;
		border-radius: 8px;
		color: var(--ink-2);
		font-weight: 550;
		text-align: center;
		text-decoration: none;
	}
	.tabs a[aria-current='page'] {
		background: var(--surface-2);
		color: var(--ink-1);
		font-weight: 620;
	}
	.wide {
		width: 100%;
		min-height: 36px;
	}
	.error {
		color: var(--color-error);
	}
	details {
		margin-top: 20px;
	}
	summary {
		cursor: pointer;
		color: var(--ink-2);
	}
	details[open] summary {
		margin-bottom: 0.5rem;
	}
	@media (pointer: coarse) {
		.tabs a,
		.wide {
			min-height: 44px;
			align-content: center;
		}
	}
</style>
