<script lang="ts">
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import { MFA_POLICY, PASSWORD_LOGIN } from '#lib/enterprise.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.policies);
	const f = $derived(i.f);
	let editing = $state<'password_login' | 'mfa' | null>(null);
	let open = $state(false);
	let value = $state('');

	function edit(key: 'password_login' | 'mfa') {
		editing = key;
		value = data.settings[key] ?? '';
		open = true;
	}
	const label = (key: 'password_login' | 'mfa', v: string | undefined) =>
		v === undefined ? '—' : ((t.values[key] as Record<string, string>)[v] ?? v);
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
	{#if !data.available}
		<EmptyState icon="filter" title={t.unavailable.title} description={t.unavailable.desc} />
	{:else}
		<table class="table">
			<thead>
				<tr><th scope="col">{t.cols.policy}</th><th scope="col">{t.cols.value}</th><th scope="col"><span class="sr-only">{t.cols.actions}</span></th></tr>
			</thead>
			<tbody>
				<tr>
					<td class="primary">{t.keys.passwordLogin}<span class="sub">{t.help.passwordLogin}</span></td>
					<td data-label={t.cols.value}>{label('password_login', data.settings.password_login)}</td>
					<td class="actions"><button class="btn small" type="button" data-key="e" data-opens-confirm onclick={() => edit('password_login')}>{t.change}</button></td>
				</tr>
				<tr>
					<td class="primary">{t.keys.mfa}<span class="sub">{t.help.mfa}</span></td>
					<td data-label={t.cols.value}>{label('mfa', data.settings.mfa)}</td>
					<td class="actions"><button class="btn small" type="button" data-key="e" data-opens-confirm onclick={() => edit('mfa')}>{t.change}</button></td>
				</tr>
				<tr>
					<td class="primary">{t.keys.ssoTtl}</td>
					<td data-label={t.cols.value}>{data.settings.sso_session_ttl ?? '—'}</td>
					<td></td>
				</tr>
			</tbody>
		</table>
	{/if}
</div>

{#if editing}
	<ConfirmDialog bind:open title={fmt(t.editTitle, { policy: editing === 'mfa' ? t.keys.mfa : t.keys.passwordLogin })} action="?/set"
		fields={{ key: editing }} confirmLabel={t.save} danger={editing === 'password_login'}
		ready={value !== '' && value !== data.settings[editing]}>
		<div class="field">
			<label for="pol-value">{t.cols.value}</label>
			<select id="pol-value" name="value" bind:value>
				{#each editing === 'mfa' ? MFA_POLICY : PASSWORD_LOGIN as v (v)}
					<option value={v}>{label(editing, v)}</option>
				{/each}
			</select>
		</div>
		<p class="hint">{editing === 'mfa' ? t.help.mfaEdit : t.help.passwordLoginEdit}</p>
	</ConfirmDialog>
{/if}
