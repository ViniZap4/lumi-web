<script lang="ts">
	// Webhooks across books (SPEC-EVENTS §11): host and masked path, status and reason, counts; pause, resume, disable
	// and delete with step-up (the dialog asks the password on 428). Disable and delete ask for the typed host. No URL,
	// secret, payload or note id ever reaches this page.
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import StatCard from '#lib/components/StatCard.svelte';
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
	const sub = (k: string) => (data.available ? (data.stats?.subscriptions[k] ?? 0) : 0);
	const del = (k: string) => (data.available ? (data.stats?.deliveries[k] ?? 0) : 0);
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle} />

{#if !data.available}
	<div class="table-card"><EmptyState icon="plug" title={t.unavailableTitle} description={t.unavailableDesc} /></div>
{:else}
	{#if data.stats}
		<div class="wh-stats">
			<StatCard label={t.stats.active} icon="check" value={f.formatInt(sub('active'))} href="?estado=active" />
			<StatCard label={t.stats.paused} icon="clock" value={f.formatInt(sub('paused'))} href="?estado=paused" />
			<StatCard label={t.stats.disabled} icon="ban" value={f.formatInt(sub('disabled'))} href="?estado=disabled"
				tone={sub('disabled') > 0 ? 'warn' : 'neutral'} />
			<StatCard label={t.stats.pending} icon="activity" value={f.formatInt(del('pending'))}
				hint={data.stats.oldestPendingSeconds > 0 ? `${t.stats.oldest}: ${f.formatDuration(data.stats.oldestPendingSeconds * 1000)}` : undefined} />
			<StatCard label={t.stats.dead} icon="alert" value={f.formatInt(del('dead'))} tone={del('dead') > 0 ? 'alert' : 'neutral'} />
		</div>
	{/if}
	{#if data.status}
		<p class="muted filter">{t.filterLabel}: {t.states[data.status]} · <a href="/webhooks">{t.filterAll}</a></p>
	{/if}

	<div class="table-card">
		{#if data.items.length === 0}
			<EmptyState icon="plug" title={t.emptyTitle} description={t.emptyDesc} />
		{:else}
			<div class="table-scroll">
				<table class="table">
					<thead>
						<tr>
							<th scope="col">{t.cols.destination}</th>
							<th scope="col">{t.cols.book}</th>
							<th scope="col">{t.cols.types}</th>
							<th scope="col">{t.cols.state}</th>
							<th scope="col">{t.cols.lastOk}</th>
							<th scope="col" class="num">{t.cols.rate}</th>
							<th scope="col" class="num">{t.cols.queue}</th>
							<th scope="col"><span class="sr-only">{t.cols.actions}</span></th>
						</tr>
					</thead>
					<tbody>
						{#each data.items as w (w.id)}
							{@const book = w.vaultId ? data.books[w.vaultId] : undefined}
							{@const rate = pct(w.successRate24h)}
							<tr data-copy={w.id} class:dim={w.status !== 'active'} data-testid="webhook-row">
								<td class="primary">
									<span>
										<span class="mono">{w.urlMasked}</span>
										<span class="sub muted">{fmt(t.owner, { id: shortId(w.ownerId) })}</span>
									</span>
								</td>
								<td data-label={t.cols.book}>
									{#if book?.name}{book.name}{:else if book}<span class="mono">@{book.owner} · {shortId(w.vaultId ?? '')}</span>{:else}<span class="mono muted">{w.vaultId ? shortId(w.vaultId) : '—'}</span>{/if}
								</td>
								<td data-label={t.cols.types} class="mono small">{w.types.join(', ')}</td>
								<td data-label={t.cols.state}>
									<StatePill state={pill(w.status)} label={t.states[w.status]} />
									{#if w.disabledReason}<span class="sub warn" data-testid="webhook-reason">{reason(w.disabledReason)}</span>{/if}
									{#if w.failingSince && w.status === 'active'}<span class="sub warn">{fmt(t.failingSince, { when: f.formatRelative(w.failingSince) })}</span>{/if}
								</td>
								<td data-label={t.cols.lastOk} title={w.lastSuccessAt ? f.formatDateTime(w.lastSuccessAt) : ''}>{w.lastSuccessAt ? f.formatRelative(w.lastSuccessAt) : t.never}</td>
								<td data-label={t.cols.rate} class="num">{rate === null ? '—' : `${rate}%`}</td>
								<td data-label={t.cols.queue} class="num">{f.formatInt(w.pending)} / <span class:warn={w.dead > 0}>{f.formatInt(w.dead)}</span></td>
								<td class="actions">
									{#each actionsFor(w.status) as a (a)}
										<button class="btn small" class:danger={a === 'disable'} type="button" data-opens-confirm onclick={() => ask(w, a)}>{t.actions[a]}</button>
									{/each}
									<button class="btn small danger" type="button" data-key="d" data-opens-confirm onclick={() => ask(w, 'delete')}>{t.actions.delete}</button>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</div>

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
	.wh-stats {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
		gap: 0.75rem;
		margin-bottom: 1rem;
	}
	.filter {
		margin: 0 0 0.6rem;
		font-size: 0.85rem;
	}
	.warn {
		color: var(--color-warning);
	}
	.small {
		font-size: 0.8rem;
	}
</style>
