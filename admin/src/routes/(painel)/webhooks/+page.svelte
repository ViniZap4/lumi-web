<script lang="ts">
	// Webhooks across books (SPEC-EVENTS §11): host and masked path, status and reason, counts; pause, resume, disable
	// and delete with step-up (the dialog asks the password on 428). Disable and delete ask for the typed host. No URL,
	// secret, payload or note id ever reaches this page.
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Facts from '#lib/components/Facts.svelte';
	import FilterMenu from '#lib/components/FilterMenu.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import Row from '#lib/components/Row.svelte';
	import Rows from '#lib/components/Rows.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
	import { shortId } from '#lib/format.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import { actionsFor, pct, type AdminWebhook, type WebhookAction } from '#lib/webhooks.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.webhooks);
	const f = $derived(i.f);

	let target = $state<AdminWebhook | null>(null);
	let action = $state<WebhookAction | 'delete'>('pause');
	let open = $state(false);

	function ask(w: AdminWebhook, a: WebhookAction | 'delete') {
		target = w;
		action = a;
		open = true;
	}
	const pill = (s: AdminWebhook['status']) => (s === 'active' ? 'active' : s === 'paused' ? 'locked' : 'disabled');
	const reason = (r: string | null) => (r ? ((t.reasons as Record<string, string>)[r] ?? r) : '');
	const typed = $derived(action === 'delete' || action === 'disable');
	const titles = $derived({ pause: t.dialog.pauseTitle, resume: t.dialog.resumeTitle, disable: t.dialog.disableTitle, delete: t.dialog.deleteTitle });
	const bodies = $derived({ pause: t.dialog.pauseBody, resume: t.dialog.resumeBody, disable: t.dialog.disableBody, delete: t.dialog.deleteBody });
	const statuses = ['active', 'paused', 'disabled'] as const;
	const filters = $derived([
		{ label: t.filterAll, href: '/webhooks', on: !data.available || !data.status },
		...statuses.map((s) => {
			const n = data.available ? data.stats?.subscriptions[s] : undefined;
			return { label: n === undefined ? t.stats[s] : `${t.stats[s]} (${f.formatInt(n)})`, href: `/webhooks?estado=${s}`, on: data.available && data.status === s };
		})
	]);
	const del = (k: string) => (data.available ? (data.stats?.deliveries[k] ?? 0) : 0);
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader title={t.title} subtitle={t.subtitle} />

{#if !data.available}
	<EmptyState title={t.unavailableTitle} description={t.unavailableDesc} />
{:else}
	<div class="toolbar"><FilterMenu label={t.filterLabel} options={filters} /></div>

	{#if data.stats}
		<Panel id="webhook-deliveries" title={t.deliveries}>
			<Facts items={[
				{ label: t.stats.pending, value: f.formatInt(del('pending')) },
				...(data.stats.oldestPendingSeconds > 0 ? [{ label: t.stats.oldest, value: f.formatDuration(data.stats.oldestPendingSeconds * 1000) }] : []),
				{ label: t.stats.dead, value: f.formatInt(del('dead')), warn: del('dead') > 0 }
			]} />
		</Panel>
	{/if}

	<Panel id="webhook-list" title={t.list} count={data.items.length || undefined}>
		{#if data.items.length === 0}
			<p>{t.emptyTitle}. {t.emptyDesc}</p>
		{:else}
			<Rows shape="say">
				{#each data.items as w (w.id)}
					{@const book = w.vaultId ? data.books[w.vaultId] : undefined}
					{@const rate = pct(w.successRate24h)}
					<Row label={w.host} data-copy={w.id} data-testid="webhook-row" actions={[
						...actionsFor(w.status).map((a) => ({ label: t.actions[a], danger: a === 'disable', run: () => ask(w, a) })),
						{ label: t.actions.delete, key: 'd', danger: true, run: () => ask(w, 'delete') }
					]}>
						<strong class="mono">{w.urlMasked}</strong><StatePill state={pill(w.status)} label={t.states[w.status]} />
						{#if w.disabledReason}<span class="sub line warn" data-testid="webhook-reason">{reason(w.disabledReason)}</span>{/if}
						{#if w.failingSince && w.status === 'active'}<span class="sub line warn">{fmt(t.failingSince, { when: f.formatRelative(w.failingSince) })}</span>{/if}
						<span class="sub line">{t.cols.book}: {#if book?.name}{book.name}{:else if book}<span class="mono">@{book.owner} · {shortId(w.vaultId ?? '')}</span>{:else}<span class="mono">{w.vaultId ? shortId(w.vaultId) : '—'}</span>{/if} · {fmt(t.owner, { id: shortId(w.ownerId) })} · {t.cols.types}: <span class="mono">{w.types.join(', ')}</span></span>
						<span class="sub line"><span title={w.lastSuccessAt ? f.formatDateTime(w.lastSuccessAt) : undefined}>{t.cols.lastOk}: {w.lastSuccessAt ? f.formatRelative(w.lastSuccessAt) : t.never}</span> · {t.cols.rate}: {rate === null ? '—' : `${rate}%`} · {t.cols.queue}: {f.formatInt(w.pending)} / <span class:warn={w.dead > 0}>{f.formatInt(w.dead)}</span></span>
					</Row>
				{/each}
			</Rows>
		{/if}
	</Panel>

	{#if target}
		{#key `${target.id}:${action}`}
			<ConfirmDialog bind:open title={fmt(titles[action], { host: target.host })} action="?/{action}" fields={{ webhook: target.id }}
				confirmLabel={t.actions[action]} danger={typed} requireText={typed ? target.host : undefined} requireLabel={t.dialog.typeHost}>
				<p>{bodies[action]}</p>
			</ConfirmDialog>
		{/key}
	{/if}
{/if}

<style>
	.warn {
		color: var(--color-warning);
	}
</style>
