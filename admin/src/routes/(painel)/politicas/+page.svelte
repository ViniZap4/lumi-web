<script lang="ts">
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import { POLICY_VALUES, type PolicyKey, shortDuration } from '#lib/enterprise.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.policies);
	const f = $derived(i.f);
	const p = $derived(data.policies);
	let editing = $state<PolicyKey | null>(null);
	let open = $state(false);
	let value = $state('');

	const current = (key: PolicyKey) => (key === 'registration' ? p?.registration?.value : p?.passwordLogin) ?? '';
	const name = (key: PolicyKey) => (key === 'registration' ? t.keys.registration : t.keys.passwordLogin);
	const label = (key: PolicyKey, v: string) => (t.values[key] as Record<string, string>)[v] ?? v;
	/** Opening sign-up exposes the server, so the dialog says so and the server asks for the password; closing is plain and quick. */
	const opening = $derived(editing === 'registration' && value === 'open' && current('registration') !== 'open');

	const effects = $derived.by((): (string | { warn: string })[] => {
		if (!editing || value === current(editing)) return [];
		if (opening) return [{ warn: t.effects.opening.exposed }, t.effects.opening.internet, t.effects.opening.password];
		if (editing === 'registration') return Object.values(t.effects.closing);
		if (value === 'enabled') return Object.values(t.effects.passwordOn);
		if (value === 'admin_only') return [{ warn: t.effects.adminOnly }, t.effects.passwordOff.sso, t.effects.passwordOff.password];
		return [{ warn: t.effects.passwordOff.who }, t.effects.passwordOff.sso, t.effects.passwordOff.password];
	});

	function edit(key: PolicyKey) {
		editing = key;
		value = current(key);
		open = true;
	}
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader title={t.title} subtitle={t.subtitle} />

{#snippet row(name: string, help: string, value: string, key: PolicyKey | null, warn = false)}
	<tr>
		<td class="primary wide">{name}<span class="sub">{help}</span></td>
		<td class="end" class:warn>
			{#if key}
				<button class="value" type="button" data-key="e" data-opens-confirm data-legend={t.change} onclick={() => edit(key)}><span class="sr-only">{t.change} {name}: </span>{value}<Icon name="chevronDown" size={12} /></button>
			{:else}{value}{/if}
		</td>
	</tr>
{/snippet}

{#if !p}
	<EmptyState title={t.unavailable.title} description={t.unavailable.desc} />
{:else}
	<section class="block" aria-labelledby="pol-server">
		<h2 id="pol-server">{t.server}</h2>
		<table class="table">
			<tbody>
				{#if p.registration}
					{@const isOpen = p.registration.value === 'open'}
					{@render row(t.keys.registration, `${isOpen ? t.help.registrationIsOpen : t.help.registration} ${t.source[p.registration.source]}.`, label('registration', p.registration.value), 'registration', isOpen)}
				{/if}
				{@render row(t.keys.passwordLogin, t.help.passwordLogin, label('password_login', p.passwordLogin), 'password_login')}
				{@render row(t.keys.ssoTtl, t.help.ssoTtl, shortDuration(p.ssoSessionTtl), null)}
			</tbody>
		</table>
	</section>
{/if}
{#if data.org}
	<section class="block" aria-labelledby="pol-org">
		<div class="card-head"><h2 id="pol-org">{data.org.name}</h2><a href="/organizacao">{t.inOrg}</a></div>
		<table class="table">
			<tbody>
				{@render row(t.keys.defaultRole, t.help.defaultRole, i.t.org.roles[data.org.defaultRole], null)}
				{@render row(t.keys.retention, t.help.retention, f.plural(i.t.org.days, data.org.auditRetentionDays), null)}
			</tbody>
		</table>
	</section>
{/if}

{#if editing}
	<ConfirmDialog bind:open title={fmt(t.editTitle, { policy: name(editing) })} action="?/set"
		fields={{ key: editing }} confirmLabel={opening ? t.openSignup : t.save} danger={editing === 'password_login' || opening}
		{effects} live
		ready={value !== '' && value !== current(editing)}>
		<div class="field">
			<label for="pol-value">{t.value}</label>
			<select id="pol-value" name="value" bind:value>
				{#each POLICY_VALUES[editing] as v (v)}
					<option value={v}>{label(editing, v)}</option>
				{/each}
			</select>
		</div>
	</ConfirmDialog>
{/if}

<style>
	.table td {
		padding-block: 6px;
	}
	.sub {
		display: block;
	}
	.end {
		text-align: right;
		white-space: nowrap;
	}
	.value {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		min-height: 27px;
		margin-right: -8px;
		padding: 0 7px;
		border: 1px solid transparent;
		border-radius: var(--radius-sm);
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}
	.warn {
		color: var(--color-warning);
	}
	tr:is(:hover, :global([data-cursor])) .value {
		border-color: var(--color-border-strong);
		background: var(--color-background);
	}
	@media (pointer: coarse) {
		.value {
			min-height: 36px;
			border-color: var(--color-border-strong);
		}
	}
</style>
