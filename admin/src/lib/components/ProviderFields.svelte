<script lang="ts">
	// The fields of one provider, new or saved (SPEC-ENTERPRISE §9.1). Each preset asks only for what it needs. The
	// client secret is write-only: never prefilled, never bound to state; a saved one is only asked again after "Trocar segredo".
	import { onMount, tick } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import { type Preset, type ProviderDetail, extraScopes, hiddenRestrictions, publicMail } from '#lib/providers.ts';

	type Props = { preset: Preset; provider: ProviderDetail | null; slug?: string; hasOrg: boolean; invalidField: string | null; changingSecret?: boolean };
	let { preset, provider: p, slug = '', hasOrg, invalidField, changingSecret = $bindable(false) }: Props = $props();

	const i = i18n();
	const t = $derived(i.t.providers.form);
	const f = $derived(i.f);
	const uid = $props.id();
	// `defaultValue`, never `value`: on a page that was loaded whole, the first re-render writes `value` back over what
	// was typed (a refusal would empty the form).
	// The form owns what is typed from here on; a save refreshes the page data with the same values.
	// svelte-ignore state_referenced_locally
	let name = $state(p ? p.name : preset === 'oidc' ? '' : i.t.providers.presets[preset].name);
	// svelte-ignore state_referenced_locally
	let jit = $state(p?.jit ?? false);
	// svelte-ignore state_referenced_locally
	let role = $state(p?.role ?? 'member');
	// svelte-ignore state_referenced_locally
	let domains = $state((p?.domains ?? []).join(', '));
	const open = $derived(publicMail(domains));
	const hidden = $derived(p ? hiddenRestrictions(p) : []);
	const askSecret = $derived(!p?.secretSet || p.secretUnreadable || changingSecret);
	let secretBox: HTMLDivElement | undefined = $state();
	const byIssuer = $derived(preset === 'keycloak' || preset === 'authentik' || preset === 'oidc');
	let first: HTMLInputElement | undefined = $state();
	const secretHint = $derived(p ? (p.secretSet ? t.secretChangeHint : t.secretMissingHint) : preset === 'microsoft' ? t.secretMicrosoftHint : t.secretNewHint);

	async function changeSecret(on: boolean) {
		changingSecret = on;
		await tick();
		secretBox?.querySelector<HTMLElement>(on ? 'input' : 'button')?.focus();
	}

	onMount(() => {
		if (!p) first?.focus();
	});
</script>

{#snippet text(id: string, label: string, value: string, hint: string, o: { required?: boolean; mono?: boolean; max?: number; type?: 'text' | 'url' } = {})}
	<div class="field">
		<label for="{uid}-{id}">{label}</label>
		<input id="{uid}-{id}" name={id} type="text" class:mono={o.mono} defaultValue={value} required={o.required} maxlength={o.max ?? 2048}
			inputmode={o.type === 'url' ? 'url' : undefined} autocomplete="off" autocapitalize="off" spellcheck="false"
			aria-describedby="{uid}-{id}-hint" aria-invalid={invalidField === id ? 'true' : undefined} />
		<span class="hint" id="{uid}-{id}-hint">{hint}</span>
	</div>
{/snippet}

{#snippet mail(hint: string)}
	<div class="field">
		<label for="{uid}-domains">{t.domains}</label>
		<input id="{uid}-domains" name="domains" type="text" bind:value={domains} maxlength="2048" autocomplete="off" autocapitalize="off" spellcheck="false"
			aria-describedby="{uid}-domains-hint {uid}-domains-open" aria-invalid={invalidField === 'domains' ? 'true' : undefined} />
		<span class="hint" id="{uid}-domains-hint">{hint}</span>
		<span class="open" id="{uid}-domains-open" role="status">{#if open.length > 0}{f.plural(t.publicMail, open.length, { list: open.join(', ') })}{/if}</span>
	</div>
{/snippet}

{#snippet check(id: string, label: string, checked: boolean, hint: string)}
	<label class="check field">
		<input type="checkbox" name={id} defaultChecked={checked} aria-describedby="{uid}-{id}-hint" />
		<span>{label}<span class="hint" id="{uid}-{id}-hint">{hint}</span></span>
	</label>
{/snippet}

<div class="field">
	<label for="{uid}-name">{t.name}</label>
	<input bind:this={first} id="{uid}-name" name="name" type="text" bind:value={name} required maxlength="120" autocomplete="off"
		aria-describedby="{uid}-name-hint" aria-invalid={invalidField === 'name' ? 'true' : undefined} />
	<span class="hint" id="{uid}-name-hint">{fmt(t.nameHint, { name: name.trim() || '…' })}</span>
</div>

{#if preset === 'microsoft'}
	{@render text('tenant', t.tenant, p?.tenant ?? '', t.tenantHint, { required: true, mono: true, max: 64 })}
{:else if byIssuer}
	{@render text('issuer', t.issuer, p?.issuer ?? '', t.issuerHints[preset as 'keycloak' | 'authentik' | 'oidc'], { required: true, mono: true, type: 'url' })}
	{#if preset === 'oidc'}
		{@render text('discovery_url', t.discovery, p?.discoveryUrl ?? '', t.discoveryHint, { mono: true, type: 'url' })}
	{/if}
{/if}

<div class="field">
	<label for="{uid}-client">{preset === 'microsoft' ? t.clientIdMicrosoft : t.clientId}</label>
	<input id="{uid}-client" name="client_id" type="text" class="mono" defaultValue={p?.clientId ?? ''} required maxlength="512" autocomplete="off"
		autocapitalize="off" spellcheck="false" aria-invalid={invalidField === 'client_id' ? 'true' : undefined} />
</div>
<div class="field" bind:this={secretBox}>
	{#if askSecret}
		<label for="{uid}-secret">{t.secret}</label>
		<!-- Not a login: browsers and password managers must neither fill it nor offer to save it. -->
		<input id="{uid}-secret" name="client_secret" type="password" required={!p || changingSecret} maxlength="4096" autocomplete="new-password"
			data-1p-ignore data-lpignore="true" data-bwignore="true" data-form-type="other"
			aria-describedby="{uid}-secret-hint" aria-invalid={invalidField === 'client_secret' ? 'true' : undefined} />
		<span class="hint" id="{uid}-secret-hint">{secretHint}</span>
		{#if changingSecret}<button class="btn small swap" type="button" onclick={() => changeSecret(false)}>{t.secretKeep}</button>{/if}
	{:else}
		<span class="label">{t.secret}</span>
		<span class="row"><span class="muted">{t.secretSaved}</span> <button class="btn small swap" type="button" onclick={() => changeSecret(true)}>{t.secretChange}</button></span>
	{/if}
</div>

{#if preset === 'google'}
	{@render text('hosted_domain', t.hostedDomain, p?.hostedDomain ?? '', t.hostedDomainHint, { max: 253 })}
{:else if preset === 'github'}
	{@render text('orgs', t.orgs, (p?.orgs ?? []).join(', '), t.orgsHint)}
{:else if byIssuer}
	{@render mail(t.domainsHint)}
{/if}
{#if hidden.length > 0}
	<div class="banner warn kept">
		<div>
			<p>{t.hidden}</p>
			<ul>{#each hidden as h (h.key)}<li>{t.restrictions[h.key]}: <span class="mono">{h.value}</span></li>{/each}</ul>
			<label class="check"><input type="checkbox" name="drop_restrictions" /> {t.dropHidden}</label>
		</div>
	</div>
{/if}

<label class="check field">
	<input type="checkbox" name="jit" bind:checked={jit} aria-describedby="{uid}-jit-hint" />
	<span>{t.jit}<span class="hint" id="{uid}-jit-hint">{p?.rules?.items.length ? t.jitRules : t.jitHint}</span></span>
</label>
{#if p?.jitUnrestricted}<div class="banner warn"><Icon name="alert" /><p>{t.unrestricted}</p></div>{/if}
{#if jit && hasOrg}
	<div class="field">
		<label for="{uid}-role">{t.role}</label>
		<select id="{uid}-role" name="role" bind:value={role} aria-describedby="{uid}-role-hint">
			<option value="member">{t.roles.member}</option>
			<option value="guest">{t.roles.guest}</option>
		</select>
		<span class="hint" id="{uid}-role-hint">{t.roleHint}</span>
	</div>
{/if}

<details class="advanced">
	<summary>{t.advanced}</summary>
	{#if !p}{@render text('slug', t.slug, slug, t.slugHint, { mono: true, max: 63 })}{/if}
	{#if preset !== 'github'}
		{@render text('scopes', t.scopes, extraScopes(p?.scopes ?? []).join(' '), t.scopesHint, { mono: true })}
		{@render text('groups_claim', t.groupsClaim, p?.groupsClaim ?? '', t.groupsClaimHint, { mono: true, max: 128 })}
		{@render text('username_claim', t.usernameClaim, p?.usernameClaim ?? '', t.usernameClaimHint, { mono: true, max: 128 })}
	{/if}
	{@render check('email_linking', t.emailLinking, p?.emailLinking ?? false, t.emailLinkingHint)}
	{#if !byIssuer}
		{@render mail(preset === 'microsoft' ? t.linkDomainsMicrosoft : t.linkDomainsHint)}
	{/if}
	{#if preset !== 'github'}{@render check('trust_idp_mfa', t.trustMfa, p?.trustIdpMfa ?? false, t.trustMfaHint)}{/if}
	{@render check('allow_admin_login', t.adminLogin, p?.allowAdminLogin ?? false, t.adminLoginHint)}
</details>

<style>
	.swap {
		align-self: flex-start;
	}
	.open {
		font-size: 0.8rem;
		color: var(--color-warning);
	}
	.kept ul {
		margin: 0.3rem 0;
		padding-left: 1.1rem;
		overflow-wrap: anywhere;
	}
	.check {
		flex-direction: row;
		cursor: pointer;
	}
	.check input {
		margin-top: 0.25rem;
	}
	.check .hint {
		display: block;
	}
	.advanced {
		margin: 0.25rem 0 1.1rem;
	}
	.advanced summary {
		width: fit-content;
		padding: 0.2rem 0;
		font-weight: 600;
		cursor: pointer;
	}
	.advanced[open] summary {
		margin-bottom: 0.75rem;
	}
</style>
