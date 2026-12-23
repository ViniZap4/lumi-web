<script lang="ts">
	import EmptyState from '#lib/components/EmptyState.svelte';
	import ProviderMark from '#lib/components/ProviderMark.svelte';
	import Named from '#lib/components/Named.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import ProviderDialogs from '#lib/components/ProviderDialogs.svelte';
	import Row from '#lib/components/Row.svelte';
	import Rows from '#lib/components/Rows.svelte';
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

<PageHeader title={t.title} subtitle={t.subtitle}>
	{#snippet actions()}
		{#if data.available}
			<a class="btn" data-key="a" data-safe href="/provedores/novo">{t.add}</a>
		{/if}
	{/snippet}
</PageHeader>

{#if !data.available}
	<EmptyState title={t.unavailable.title} description={t.unavailable.desc} />
{:else}
	<Panel id="provider-list" title={t.list} count={data.providers.length || undefined}>
		{#if data.providers.length === 0}
			<p>{t.empty.title}. {t.empty.desc}</p>
		{:else}
			<Rows cols={[t.cols.name, t.cols.state, t.cols.issuer, t.cols.actions]} end="wide">
				{#each data.providers as p (p.id)}
					<Row label={p.name || p.slug} opens data-copy={p.id} actions={[
						{ label: p.enabled ? t.disable : t.enable, key: 'e', run: () => { target = p; toggleOpen = true; } },
						{ label: t.delete, key: 'd', danger: true, run: () => { target = p; deleteOpen = true; } }
					]}>
						{#snippet icon()}<span class="glyph"><ProviderMark name={p.icon} /></span>{/snippet}
						<a class="row-link" href="/provedores/{p.id}"><Named name={p.name} id={p.slug} /></a>
						{#snippet value()}<StatePill state={p.enabled ? 'active' : 'off'} label={p.enabled ? t.on : t.off} />{/snippet}
						{#snippet why()}{t.presets[p.preset].name} · <span class:warn={p.secretUnreadable || !p.secretSet}>{t.cols.secret}: {p.secretUnreadable ? t.secretUnreadable : p.secretSet ? t.secretSet : t.secretUnset}</span>{#if p.issuer}<span class="sub line mono">{p.issuer}</span>{/if}{/snippet}
					</Row>
				{/each}
			</Rows>
		{/if}
	</Panel>
{/if}

{#if target}<ProviderDialogs provider={target} bind:toggleOpen bind:deleteOpen />{/if}

<style>
	.warn {
		color: var(--color-warning);
	}
</style>
