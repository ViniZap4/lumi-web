<script lang="ts">
	import Avatar from '#lib/components/Avatar.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import { shortId } from '#lib/format.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { parts } from '#lib/i18n/slots.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.sessions);
	const f = $derived(i.f);
	let target = $state<{ id: string; username: string } | null>(null);
	let open = $state(false);
	const filteredName = $derived(data.user ? (data.items[0]?.username ?? null) : null);
	const now = Date.now();
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle}>
	{#snippet actions()}
		{#if data.user}<a class="btn ghost" href="/sessoes">{t.showAll}</a>{/if}
	{/snippet}
</PageHeader>

{#if data.user}
	<p class="muted">{#each parts(t.onlyOf) as part, k (k)}{#if 'text' in part}{part.text}{:else}<a href="/usuarios/{data.user}">{filteredName ?? shortId(data.user)}</a>{/if}{/each}</p>
{/if}

<div class="table-card">
	{#if data.items.length === 0}
		<EmptyState icon="activity" title={t.emptyTitle} description={t.emptyDesc} />
	{:else}
		<div class="table-scroll">
			<table class="table">
				<thead>
					<tr>
						<th scope="col">{t.cols.user}</th>
						<th scope="col">{t.cols.session}</th>
						<th scope="col">{t.cols.client}</th>
						<th scope="col">{t.cols.created}</th>
						<th scope="col">{t.cols.lastUsed}</th>
						<th scope="col">{t.cols.expires}</th>
						<th scope="col"><span class="sr-only">{t.cols.actions}</span></th>
					</tr>
				</thead>
				<tbody>
					{#each data.items as s (s.id)}
						{@const idle = now - Date.parse(s.lastUsedAt) > 7 * 24 * 3600_000}
						<tr data-copy={s.id}>
							<td class="primary">
								<a class="row-link" href="/usuarios/{s.userId}"><Avatar name={s.username} size={26} /> {s.username}</a>
							</td>
							<td data-label={t.cols.session} class="mono" title={s.id}>{shortId(s.id)}</td>
							<td data-label={t.cols.client}>{t.clients[s.client]}</td>
							<td data-label={t.cols.created} title={f.formatDateTime(s.createdAt)}>{f.formatDate(s.createdAt)}</td>
							<td data-label={t.cols.lastUsed} title={f.formatDateTime(s.lastUsedAt)} class:muted={idle}>{f.formatRelative(s.lastUsedAt)}</td>
							<td data-label={t.cols.expires} title={f.formatDateTime(s.expiresAt)}>{f.formatRelative(s.expiresAt)}</td>
							<td class="actions">
								<button class="btn small danger" type="button" data-key="d" data-opens-confirm onclick={() => { target = { id: s.id, username: s.username }; open = true; }}>
									{t.end}
								</button>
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
	<ConfirmDialog bind:open title={fmt(t.dialog.title, { name: target.username })} action="?/revoke"
		fields={{ session: target.id }} confirmLabel={t.dialog.confirm} danger>
		<p>{fmt(t.dialog.body, { id: shortId(target.id) })}</p>
	</ConfirmDialog>
{/if}
