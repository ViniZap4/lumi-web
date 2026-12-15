<script lang="ts">
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
	import type { Provider } from '#lib/enterprise.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.providers);
	let target = $state<Provider | null>(null);
	let toggleOpen = $state(false);
	let deleteOpen = $state(false);
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle} />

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
						<tr data-copy={p.id} class:dim={!p.enabled}>
							<td class="primary"><span>{p.name || p.slug}<span class="sub mono">{p.slug}</span></span></td>
							<td data-label={t.cols.kind}>{p.kind}</td>
							<td data-label={t.cols.issuer} class="mono">{p.issuer || '—'}</td>
							<td data-label={t.cols.secret}>{p.secretSet ? t.secretSet : t.secretUnset}</td>
							<td data-label={t.cols.state}><StatePill state={p.enabled ? 'active' : 'disabled'} label={p.enabled ? t.on : t.off} /></td>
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
{#if data.available}<p class="hint">{t.note}</p>{/if}

{#if target}
	<ConfirmDialog bind:open={toggleOpen} title={fmt(target.enabled ? t.disableTitle : t.enableTitle, { name: target.name || target.slug })}
		action="?/toggle" fields={{ provider: target.id }} confirmLabel={target.enabled ? t.disable : t.enable} danger={target.enabled}>
		<p>{target.enabled ? t.disableBody : t.enableBody}</p>
	</ConfirmDialog>
	<ConfirmDialog bind:open={deleteOpen} title={fmt(t.deleteTitle, { name: target.name || target.slug })} action="?/delete"
		fields={{ provider: target.id }} confirmLabel={t.delete} danger requireText={target.slug}>
		<p>{t.deleteBody}</p>
	</ConfirmDialog>
{/if}
