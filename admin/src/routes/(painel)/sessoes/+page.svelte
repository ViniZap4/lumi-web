<script lang="ts">
	import Disc from '#lib/components/Disc.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import FilterMenu from '#lib/components/FilterMenu.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import Row from '#lib/components/Row.svelte';
	import Rows from '#lib/components/Rows.svelte';
	import { shortId } from '#lib/format.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.sessions);
	const f = $derived(i.f);
	let target = $state<{ id: string; username: string } | null>(null);
	let open = $state(false);
	const filteredName = $derived(data.user ? (data.items[0]?.username ?? null) : null);
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader title={t.title} subtitle={t.subtitle} />

{#if data.user}
	<div class="toolbar">
		<FilterMenu label={t.cols.user} options={[{ label: t.anyone, href: '/sessoes', on: false }, { label: filteredName ?? shortId(data.user), href: `/sessoes?usuario=${data.user}`, on: true }]} />
	</div>
{/if}

<Panel id="sessions-open" title={t.open} count={data.items.length ? `${data.items.length}${data.next ? '+' : ''}` : undefined}>
	{#if data.items.length === 0}
		<p>{t.emptyTitle}. {t.emptyDesc}</p>
	{:else}
		<Rows cols={[t.cols.user, t.cols.client, t.cols.lastUsed, t.cols.actions]} end="actions">
			{#each data.items as s (s.id)}
				<Row label={s.username} opens data-copy={s.id} actions={[{ label: t.end, key: 'd', danger: true, run: () => { target = { id: s.id, username: s.username }; open = true; } }]}>
					{#snippet icon()}<Disc name={s.username} />{/snippet}
					<a class="row-link" href="/usuarios/{s.userId}">{s.username}</a>
					{#snippet value()}{t.clients[s.client]}{/snippet}
					{#snippet why()}<span title={f.formatDateTime(s.lastUsedAt)}>{fmt(t.used, { when: f.formatRelative(s.lastUsedAt) })}</span> · <span title={f.formatDateTime(s.expiresAt)}>{fmt(t.until, { date: f.formatDate(s.expiresAt) })}</span>{/snippet}
				</Row>
			{/each}
		</Rows>
	{/if}
	<Pager next={data.next} label={t.pagerLabel} />
</Panel>

{#if target}
	<ConfirmDialog bind:open title={fmt(t.dialog.title, { name: target.username })} action="?/revoke"
		fields={{ session: target.id }} confirmLabel={t.dialog.confirm} danger>
		<p>{fmt(t.dialog.body, { id: shortId(target.id) })}</p>
	</ConfirmDialog>
{/if}
