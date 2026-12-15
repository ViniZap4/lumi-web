<script lang="ts">
	import { enhance } from '$app/forms';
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

<main class="login">
	<div class="brand">
		<span class="logo" aria-hidden="true">◆</span>
		<div>
			<h1>lumi</h1>
			<p class="muted">{t.subtitle}</p>
		</div>
	</div>
	{#if data.reason}
		<p class="banner info" role="status">{data.reason}</p>
	{/if}
	<nav class="tabs" aria-label={t.method}>
		<a href="?aba=usuario" aria-current={tab === 'usuario' ? 'page' : undefined} data-sveltekit-replacestate>{t.tabUser}</a>
		<a href="?aba=token" aria-current={tab === 'token' ? 'page' : undefined} data-sveltekit-replacestate>{t.tabToken}</a>
	</nav>
	{#if tab === 'usuario' && form && 'mfa' in form && form.mfa}
		<!-- Second factor (SPEC-ENTERPRISE §13.3): the password was right; the code finishes the sign-in. -->
		<form method="POST" action="?/mfa" class="card" use:enhance={submit}>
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
		<form method="POST" action="?/usuario" class="card" use:enhance={submit}>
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
		<details class="card">
			<summary>{t.noEntry}</summary>
			<p>{t.noEntryBody}</p>
			<pre class="cmd">{t.grantCmd}</pre>
			<p class="hint">
				{#each parts(t.noEntryHint) as part, k (k)}{#if 'text' in part}{part.text}{:else if part.slot === 'env'}<code>LUMI_ADMIN_USERNAME</code>{:else}<code>{t.unlockCmd}</code>{/if}{/each}
			</p>
		</details>
	{:else}
		<form method="POST" action="?/token" class="card" use:enhance={submit}>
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
		<details class="card">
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
		max-width: 28rem;
		margin: 12vh auto 2rem;
		padding: 0 1rem;
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 0.85rem;
		margin-bottom: 1.5rem;
	}
	.brand h1 {
		margin: 0;
		font-family: var(--font-mono);
		font-size: 1.6rem;
	}
	.brand p {
		margin: 0;
	}
	.logo {
		display: grid;
		place-items: center;
		width: 48px;
		height: 48px;
		border-radius: 13px;
		background: linear-gradient(135deg, var(--color-primary), var(--color-secondary));
		color: var(--color-on-primary);
		font-size: 1.3rem;
		box-shadow: var(--shadow-2);
	}
	.card {
		padding: 1.4rem;
	}
	.tabs {
		display: flex;
		gap: 0.25rem;
		margin-bottom: 0.75rem;
		border-bottom: 1px solid var(--color-border);
	}
	.tabs a {
		padding: 0.5rem 0.9rem;
		color: var(--color-text-2);
		text-decoration: none;
		font-weight: 600;
		border-bottom: 2px solid transparent;
		margin-bottom: -1px;
	}
	.tabs a[aria-current='page'] {
		color: var(--color-text);
		border-bottom-color: var(--color-primary);
	}
	.tabs a:focus-visible {
		outline: 2px solid var(--color-primary);
		outline-offset: 2px;
	}
	.wide {
		width: 100%;
		min-height: 40px;
	}
	.error {
		color: var(--color-error);
	}
	summary {
		cursor: pointer;
		font-weight: 600;
		color: var(--color-text-2);
	}
	details[open] summary {
		margin-bottom: 0.5rem;
	}
</style>
