<script lang="ts">
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import ProviderMark from '#lib/components/ProviderMark.svelte';
	import ProviderFields from '#lib/components/ProviderFields.svelte';
	import Row from '#lib/components/Row.svelte';
	import Rows from '#lib/components/Rows.svelte';
	import StepUpForm from '#lib/components/StepUpForm.svelte';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import { PRESETS } from '#lib/providers.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.providers);
	const title = $derived(data.preset ? fmt(t.addAs, { name: t.presets[data.preset].name }) : t.addTitle);
	let invalidField = $state<string | null>(null);
</script>

<svelte:head>
	<title>{title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader {title} back={data.preset ? [{ href: '/provedores', label: t.title }, { href: '/provedores/novo', label: t.addTitle }] : { href: '/provedores', label: t.title }}
	subtitle={data.preset ? t.step1 : t.addSubtitle} />

{#if !data.preset}
	<Panel id="provider-kinds" title={t.services}>
		<Rows end="arrow">
			{#each PRESETS as p (p)}
				<Row opens>
					{#snippet icon()}<span class="glyph"><ProviderMark name={p === 'microsoft' || p === 'google' || p === 'github' ? p : 'generic'} /></span>{/snippet}
					<a class="row-link" href="/provedores/novo?tipo={p}">{t.presets[p].name}</a>
					{#snippet why()}{t.presets[p].desc}{/snippet}
				</Row>
			{/each}
		</Rows>
	</Panel>
{:else}
	{#key data.preset}
		<Panel id="before-title" title={t.before.title}>
			<div class="panel-in">
				<ol>
					{#each t.before[data.preset] as line (line)}<li>{line}</li>{/each}
				</ol>
			</div>
		</Panel>
		<Panel id="provider-form" title={t.form.title}>
			<div class="panel-in">
				<StepUpForm action="/provedores/novo?tipo={data.preset}" submitLabel={t.form.saveNew} label={title} bind:invalidField>
					<input type="hidden" name="preset" value={data.preset} />
					<ProviderFields preset={data.preset} provider={null} slug={data.slug} hasOrg={data.hasOrg} {invalidField} />
				</StepUpForm>
			</div>
		</Panel>
	{/key}
{/if}

<style>
	ol {
		margin: 0;
		padding-inline-start: 1.25rem;
		color: var(--ink-1);
	}
	li {
		margin-bottom: 0.35rem;
	}
</style>
