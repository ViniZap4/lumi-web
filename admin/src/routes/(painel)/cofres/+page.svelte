<script lang="ts">
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.vaults);
	const f = $derived(i.f);
	const roles = $derived(t.roles);
	const maxBytes = $derived(Math.max(1, ...data.items.map((v) => v.crdtBytes)));
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle} />

{#if data.deleted}
	<div class="banner ok" role="status"><Icon name="check" /><p>{fmt(t.deleted, { name: data.deleted })}</p></div>
{/if}

<div class="toolbar">
	<form method="GET" class="search grow" role="search">
		<label class="sr-only" for="busca">{t.searchLabel}</label>
		<span class="search-icon"><Icon name="search" size={16} /></span>
		<input id="busca" name="busca" type="search" placeholder={t.searchPlaceholder} value={data.q}
			maxlength="64" autocomplete="off" spellcheck="false" />
	</form>
	{#if data.q}<a class="btn ghost" href="/cofres">{t.clear}</a>{/if}
</div>

<div class="table-card">
	{#if data.items.length === 0}
		<EmptyState icon="vault" title={data.q ? t.emptySearchTitle : t.emptyTitle}
			description={data.q ? t.emptySearchDesc : t.emptyDesc} />
	{:else}
		<div class="table-scroll">
			<table class="table">
				<thead>
					<tr>
						<th scope="col">{t.cols.vault}</th>
						<th scope="col">{t.cols.owner}</th>
						<th scope="col" class="num">{t.cols.members}</th>
						<th scope="col" class="num">{t.cols.notes}</th>
						<th scope="col">{t.cols.size}</th>
						<th scope="col">{t.cols.lastChange}</th>
						<th scope="col">{t.cols.federation}</th>
					</tr>
				</thead>
				<tbody>
					{#each data.items as v (v.id)}
						<tr data-copy={v.id}>
							<td class="primary">
								<a class="row-link" href="/cofres/{v.id}">
									<span class="mono">{v.slug}</span>{#if v.name}<span class="sub">{v.name}</span>{/if}
								</a>
							</td>
							<td data-label={t.cols.owner}><a href="/usuarios/{v.owner.id}">{v.owner.username || '—'}</a></td>
							<td data-label={t.cols.members} class="num">{f.formatInt(v.members)}{v.federatedMembers ? ` + ${f.formatInt(v.federatedMembers)}` : ''}</td>
							<td data-label={t.cols.notes} class="num">{f.formatInt(v.notes)}</td>
							<td data-label={t.cols.sizeShort} class="size">
								<span class="mono">{f.formatBytes(v.crdtBytes)}</span>
								<span class="bar" aria-hidden="true"><span style:width="{Math.max(2, (v.crdtBytes / maxBytes) * 100)}%"></span></span>
							</td>
							<td data-label={t.cols.lastChange} title={f.formatDateTime(v.lastChangeAt)}>{v.lastChangeAt ? f.formatRelative(v.lastChangeAt) : '—'}</td>
							<td data-label={t.cols.federation}>
								{#if v.federation}
									<span class="fed">{roles[v.federation.role]} · {f.formatInt(v.federation.activeLinks)}</span>
									{#if v.federation.mode === 'mirror'}<span class="badge">{t.badges.mirror}</span>{/if}
									{#if v.federation.publish}<span class="badge">{t.badges.publish}</span>{/if}
								{:else}<span class="muted">—</span>{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</div>
<Pager next={data.next} label={t.pagerLabel} />
{#if data.items.length > 1}<p class="hint">{t.orderHint}</p>{/if}

<style>
	.search {
		position: relative;
	}
	.search-icon {
		position: absolute;
		left: 0.65rem;
		top: 50%;
		transform: translateY(-50%);
		color: var(--color-text-dim);
		display: grid;
	}
	.search input {
		padding-left: 2.1rem;
		min-height: 38px;
	}
	.size {
		min-width: 9rem;
	}
	.bar {
		display: block;
		height: 4px;
		margin-top: 0.3rem;
		border-radius: 999px;
		background: var(--color-selected-bg);
		overflow: hidden;
	}
	.bar span {
		display: block;
		height: 100%;
		background: var(--color-primary);
		border-radius: inherit;
	}
	.badge {
		margin-left: 0.3rem;
		padding: 0 0.45rem;
		border-radius: 999px;
		font-size: 0.74rem;
		background: var(--color-selected-bg);
		color: var(--color-text-dim);
	}
	.fed {
		color: var(--color-accent);
	}
</style>
