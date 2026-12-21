<script lang="ts">
	import PageHeader from '#lib/components/PageHeader.svelte';
	import ProviderFields from '#lib/components/ProviderFields.svelte';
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

<nav class="crumbs" aria-label={t.title}><a href="/provedores">{t.title}</a> <span aria-hidden="true">/</span></nav>
<PageHeader {title} subtitle={data.preset ? t.step1 : t.addSubtitle}>
	{#snippet actions()}
		{#if data.preset}<a class="btn ghost" href="/provedores/novo">{t.changeKind}</a>{/if}
	{/snippet}
</PageHeader>

{#if !data.preset}
	<div class="table-card">
		<table class="table">
			<tbody>
				{#each PRESETS as p (p)}
					<tr>
						<td class="primary"><a class="row-link" href="/provedores/novo?tipo={p}">{t.presets[p].name}</a></td>
						<td class="wide muted">{t.presets[p].desc}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	{#key data.preset}
		<div class="setup">
			<section aria-labelledby="before-title">
				<h2 id="before-title">{t.before.title}</h2>
				<ol>
					{#each t.before[data.preset] as line (line)}<li>{line}</li>{/each}
				</ol>
			</section>
			<StepUpForm action="/provedores/novo?tipo={data.preset}" submitLabel={t.form.saveNew} label={title} bind:invalidField>
				<input type="hidden" name="preset" value={data.preset} />
				<ProviderFields preset={data.preset} provider={null} slug={data.slug} hasOrg={data.hasOrg} {invalidField} />
			</StepUpForm>
		</div>
	{/key}
{/if}

<style>
	.setup {
		max-width: 44rem;
	}
	ol {
		margin: 0 0 1.5rem;
		padding-inline-start: 1.25rem;
		color: var(--color-text-2);
	}
	li {
		margin-bottom: 0.35rem;
	}
</style>
