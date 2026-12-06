<script lang="ts">
	import type { AdminFederation } from '#lib/admin.ts';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.federations);
	const f = $derived(i.f);
	let target = $state<AdminFederation | null>(null);
	let open = $state(false);
	const roles = $derived(t.roles);

	/** Home side only: how many control-plane changes the follower hasn't confirmed yet. */
	function lag(fd: AdminFederation): number | null {
		return fd.role === 'home' && fd.controlSeq !== null ? Math.max(0, fd.controlSeq - fd.lastAckedSeq) : null;
	}
	const active = $derived(data.items.filter((fd) => fd.status === 'active').length);
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle}>
	{#snippet actions()}
		{#if data.vault}<a class="btn ghost" href="/federacoes">{t.showAll}</a>{/if}
	{/snippet}
</PageHeader>

{#if data.items.length > 0}
	<p class="muted">{fmt(t.activeNote, { n: f.formatInt(active) })}</p>
{/if}

<div class="table-card">
	{#if data.items.length === 0}
		<EmptyState icon="globe" title={t.emptyTitle} description={t.emptyDesc} />
	{:else}
		<div class="table-scroll">
			<table class="table">
				<thead>
					<tr>
						<th scope="col">{t.cols.vault}</th>
						<th scope="col">{t.cols.peer}</th>
						<th scope="col">{t.cols.role}</th>
						<th scope="col">{t.cols.state}</th>
						<th scope="col" class="num">{t.cols.acked}</th>
						<th scope="col" class="num">{t.cols.pending}</th>
						<th scope="col">{t.cols.jurisdiction}</th>
						<th scope="col">{t.cols.created}</th>
						<th scope="col"><span class="sr-only">{t.cols.actions}</span></th>
					</tr>
				</thead>
				<tbody>
					{#each data.items as fd (fd.id)}
						{@const l = lag(fd)}
						<tr class:dim={fd.status !== 'active'} data-copy={fd.id}>
							<td class="primary"><a class="row-link" href="/cofres/{fd.vault.id}"><span class="mono">{fd.vault.slug}</span></a></td>
							<td data-label={t.cols.peer} class="url wide">{fd.peerUrl}</td>
							<td data-label={t.cols.role}>{roles[fd.role]}</td>
							<td data-label={t.cols.state}>
								<StatePill state={fd.status} />
								{#if fd.revokedAt}<span class="muted" title={f.formatDateTime(fd.revokedAt)}> {f.formatDate(fd.revokedAt)}</span>{/if}
							</td>
							<td data-label={t.cols.acked} class="num">{f.formatInt(fd.lastAckedSeq)}</td>
							<td data-label={t.cols.pending} class="num" class:warn={l !== null && l > 0 && fd.status === 'active'}>{l === null ? '—' : f.formatInt(l)}</td>
							<td data-label={t.cols.jurisdiction}>{fd.jurisdiction ?? '—'}</td>
							<td data-label={t.cols.created} class="muted">{f.formatDate(fd.createdAt)}</td>
							<td class="actions">
								{#if fd.status === 'active'}
									<button class="btn small danger" type="button" data-key="d" data-opens-confirm onclick={() => { target = fd; open = true; }}>{t.revoke}</button>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</div>
<Pager next={data.next} label={t.pagerLabel} />

{#if target}
	<ConfirmDialog bind:open title={fmt(t.dialog.title, { slug: target.vault.slug })} action="?/revoke"
		fields={{ federation: target.id, vault: target.vault.id }} confirmLabel={t.dialog.confirm} danger
		requireText={target.vault.slug} requireLabel={t.dialog.typeLabel}>
		<p>{t.dialog.bodyHead} <strong>{target.peerUrl}</strong> {t.dialog.bodyTail}</p>
	</ConfirmDialog>
{/if}

<style>
	.url {
		overflow-wrap: anywhere;
	}
	td.warn {
		color: var(--color-warning);
		font-weight: 650;
	}
</style>
