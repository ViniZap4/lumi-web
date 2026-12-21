<script lang="ts">
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import ProviderDialogs from '#lib/components/ProviderDialogs.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.providers);
	let target = $state<(typeof data.providers)[number] | null>(null);
	let toggleOpen = $state(false);
	let deleteOpen = $state(false);
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle}>
	{#snippet actions()}
		{#if data.available}
			<a class="btn primary" href="/provedores/novo"><Icon name="plus" size={16} /> {t.add}</a>
		{/if}
	{/snippet}
</PageHeader>

<div class="table-card">
	{#if !data.available}
		<EmptyState icon="link" title={t.unavailable.title} description={t.unavailable.desc} />
	{:else if data.providers.length === 0}
		<EmptyState icon="link" title={t.empty.title} description={t.empty.desc} />
	{:else}
		<div class="table-scroll">
			<table class="table">
				<thead>
					<tr>
						<th scope="col">{t.cols.name}</th>
						<th scope="col">{t.cols.kind}</th>
						<th scope="col">{t.cols.issuer}</th>
						<th scope="col">{t.cols.secret}</th>
						<th scope="col">{t.cols.state}</th>
						<th scope="col"><span class="sr-only">{t.cols.actions}</span></th>
					</tr>
				</thead>
				<tbody>
					{#each data.providers as p (p.id)}
						<tr data-copy={p.id} data-own-keys>
							<td class="primary">
								<a class="row-link" href="/provedores/{p.id}"><span>{p.name || p.slug}<span class="sub mono">{p.slug}</span></span></a>
							</td>
							<td data-label={t.cols.kind}>{t.presets[p.preset].name}</td>
							<td data-label={t.cols.issuer} class="mono issuer">{p.issuer || '—'}</td>
							<td data-label={t.cols.secret} class:warn={p.secretUnreadable || !p.secretSet}>
								{p.secretUnreadable ? t.secretUnreadable : p.secretSet ? t.secretSet : t.secretUnset}
							</td>
							<td data-label={t.cols.state}><StatePill state={p.enabled ? 'active' : 'off'} label={p.enabled ? t.on : t.off} /></td>
							<td class="actions">
								<button class="btn small" type="button" data-key="e" data-opens-confirm
									onclick={() => { target = p; toggleOpen = true; }}>{p.enabled ? t.disable : t.enable}</button>
								<button class="btn small danger" type="button" data-key="d" data-opens-confirm
									onclick={() => { target = p; deleteOpen = true; }}>{t.delete}</button>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</div>

{#if target}<ProviderDialogs provider={target} bind:toggleOpen bind:deleteOpen />{/if}

<style>
	.warn {
		color: var(--color-warning);
	}
	.issuer {
		overflow-wrap: anywhere;
	}
</style>
