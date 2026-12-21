<script lang="ts">
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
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
	/** Opening sign-up exposes the server, so the dialog says so and looks it; closing it is plain and quick. */
	const opening = $derived(editing === 'registration' && value === 'open' && current('registration') !== 'open');

	function edit(key: PolicyKey) {
		editing = key;
		value = current(key);
		open = true;
	}
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle} />

{#if data.org}
	<div class="facts-grid">
		<div class="fact"><span class="k">{t.keys.defaultRole}</span><span class="v">{i.t.org.roles[data.org.defaultRole]}</span></div>
		<div class="fact"><span class="k">{t.keys.retention}</span><span class="v">{f.plural(i.t.org.days, data.org.auditRetentionDays)}</span></div>
	</div>
	<p class="hint">{t.orgHint} <a href="/organizacao">{i.t.nav.items.org}</a></p>
{/if}

<div class="table-card">
	{#if !p}
		<EmptyState icon="filter" title={t.unavailable.title} description={t.unavailable.desc} />
	{:else}
		<table class="table">
			<thead>
				<tr><th scope="col">{t.cols.policy}</th><th scope="col">{t.cols.value}</th><th scope="col"><span class="sr-only">{t.cols.actions}</span></th></tr>
			</thead>
			<tbody>
				{#if p.registration}
					<tr>
						<td class="primary">{t.keys.registration}<span class="sub">{t.help.registration}</span></td>
						<td data-label={t.cols.value}>{label('registration', p.registration.value)}<span class="sub">{t.source[p.registration.source]}</span></td>
						<td class="actions"><button class="btn small" type="button" data-key="e" data-opens-confirm onclick={() => edit('registration')}>{t.change}</button></td>
					</tr>
				{/if}
				<tr>
					<td class="primary">{t.keys.passwordLogin}<span class="sub">{t.help.passwordLogin}</span></td>
					<td data-label={t.cols.value}>{label('password_login', p.passwordLogin)}</td>
					<td class="actions"><button class="btn small" type="button" data-key="e" data-opens-confirm onclick={() => edit('password_login')}>{t.change}</button></td>
				</tr>
				<tr>
					<td class="primary">{t.keys.ssoTtl}</td>
					<td data-label={t.cols.value}>{shortDuration(p.ssoSessionTtl)}</td>
					<td></td>
				</tr>
			</tbody>
		</table>
	{/if}
</div>

{#if editing}
	<ConfirmDialog bind:open title={fmt(t.editTitle, { policy: name(editing) })} action="?/set"
		fields={{ key: editing }} confirmLabel={opening ? t.openSignup : t.save} danger={editing === 'password_login' || opening}
		ready={value !== '' && value !== current(editing)}>
		<div class="field">
			<label for="pol-value">{t.cols.value}</label>
			<select id="pol-value" name="value" bind:value>
				{#each POLICY_VALUES[editing] as v (v)}
					<option value={v}>{label(editing, v)}</option>
				{/each}
			</select>
		</div>
		{#if editing === 'password_login'}
			<p class="hint">{t.help.passwordLoginEdit}</p>
		{:else}
			<p class={opening ? 'banner warn' : 'hint'} role="status">{opening ? t.help.registrationOpen : t.help.registrationEdit}</p>
		{/if}
	</ConfirmDialog>
{/if}

<style>
	.sub {
		display: block;
		font-size: 0.78rem;
		color: var(--color-text-dim);
		font-weight: 400;
	}
</style>
