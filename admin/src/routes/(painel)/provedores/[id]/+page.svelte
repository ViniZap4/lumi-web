<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import ProviderDialogs from '#lib/components/ProviderDialogs.svelte';
	import ProviderFields from '#lib/components/ProviderFields.svelte';
	import ProviderEntry from '#lib/components/ProviderEntry.svelte';
	import ProviderMappings from '#lib/components/ProviderMappings.svelte';
	import ProviderMark from '#lib/components/ProviderMark.svelte';
	import ProviderSetup from '#lib/components/ProviderSetup.svelte';
	import StepUpForm from '#lib/components/StepUpForm.svelte';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.providers);
	const p = $derived(data.provider);
	const name = $derived(p.name || p.slug);
	let invalidField = $state<string | null>(null);
	let changingSecret = $state(false);
	let toggleOpen = $state(false);
	let deleteOpen = $state(false);
</script>

<svelte:head>
	<title>{name} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader title={name} id={p.slug !== name.toLowerCase() ? p.slug : undefined} back={{ href: '/provedores', label: t.title }}
	subtitle={[p.enabled ? t.on : t.off, ...(t.presets[p.preset].name === name ? [] : [t.presets[p.preset].name])].join(' · ')}>
	{#snippet lead()}<span class="mark-of"><ProviderMark name={p.icon} size={22} /></span>{/snippet}
	{#snippet actions()}
		{#if p.enabled}
			<button class="btn" type="button" data-key="e" data-opens-confirm onclick={() => (toggleOpen = true)}>{t.disable}</button>
		{/if}
		<button class="btn danger" type="button" data-key="d" data-opens-confirm onclick={() => (deleteOpen = true)}>{t.delete}</button>
	{/snippet}
</PageHeader>

{#if p.secretUnreadable}<div class="banner alert" role="note"><Icon name="alert" /><p>{t.setup.unreadable}</p></div>{/if}

{#key `${p.issuer} ${p.discoveryUrl}`}
	<ProviderSetup provider={p} canTest={data.canTest} onenable={() => (toggleOpen = true)} />
{/key}

<Panel id="config-title" title={t.form.title}>
	<div class="panel-in">
		<StepUpForm action="?/save" submitLabel={t.form.save} label={t.form.title} bind:invalidField onsuccess={() => (changingSecret = false)}>
			<ProviderFields preset={p.preset} provider={p} hasOrg={data.hasOrg} {invalidField} bind:changingSecret />
		</StepUpForm>
	</div>
</Panel>

{#if p.rules}
	<ProviderEntry provider={p} rules={p.rules} groups={data.groups} />
{/if}

{#if data.mapping}
	<ProviderMappings preset={p.preset} rows={data.mapping.rows} groups={data.mapping.groups} />
{/if}

<ProviderDialogs provider={p} onlySignIn={p.onlySignIn} bind:toggleOpen bind:deleteOpen />

<style>
	.mark-of {
		display: grid;
		place-items: center;
		height: 29px;
	}
</style>
