<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import ProviderDialogs from '#lib/components/ProviderDialogs.svelte';
	import ProviderFields from '#lib/components/ProviderFields.svelte';
	import ProviderMappings from '#lib/components/ProviderMappings.svelte';
	import ProviderSetup from '#lib/components/ProviderSetup.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
	import StepUpForm from '#lib/components/StepUpForm.svelte';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.providers);
	const p = $derived(data.provider);
	const name = $derived(p.name || p.slug);
	let invalidField = $state<string | null>(null);
	let toggleOpen = $state(false);
	let deleteOpen = $state(false);
</script>

<svelte:head>
	<title>{name} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<nav class="crumbs" aria-label={t.title}><a href="/provedores">{t.title}</a> <span aria-hidden="true">/</span></nav>
<PageHeader title={name}>
	{#snippet meta()}
		<p class="row meta">
			<StatePill state={p.enabled ? 'active' : 'off'} label={p.enabled ? t.on : t.off} />
			<span>{t.presets[p.preset].name}</span>
			<span class="mono muted">{p.slug}</span>
		</p>
	{/snippet}
	{#snippet actions()}
		{#if p.enabled}
			<button class="btn" type="button" data-key="e" data-opens-confirm onclick={() => (toggleOpen = true)}>{t.disable}</button>
		{/if}
		<button class="btn danger" type="button" data-key="d" data-opens-confirm onclick={() => (deleteOpen = true)}><Icon name="trash" size={16} /> {t.delete}</button>
	{/snippet}
</PageHeader>

<div class="setup">
	{#if p.secretUnreadable}<div class="banner alert" role="note"><Icon name="alert" /><p>{t.setup.unreadable}</p></div>{/if}

	{#key `${p.issuer} ${p.discoveryUrl}`}
		<ProviderSetup provider={p} canTest={data.canTest} onenable={() => (toggleOpen = true)} />
	{/key}

	<section class="block" aria-labelledby="config-title">
		<h2 id="config-title">{t.form.title}</h2>
		<StepUpForm action="?/save" submitLabel={t.form.save} label={t.form.title} bind:invalidField>
			<ProviderFields preset={p.preset} provider={p} hasOrg={data.hasOrg} {invalidField} />
		</StepUpForm>
	</section>

	{#if data.mapping}
		<ProviderMappings preset={p.preset} rows={data.mapping.rows} groups={data.mapping.groups} />
	{/if}
</div>

<ProviderDialogs provider={p} onlySignIn={p.onlySignIn} bind:toggleOpen bind:deleteOpen />

<style>
	.setup {
		max-width: 44rem;
	}
	.meta {
		margin: 0.4rem 0 0;
	}
</style>
