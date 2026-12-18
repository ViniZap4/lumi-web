<script lang="ts">
	import { enhance } from '$app/forms';
	import type { AdminFederation } from '#lib/admin.ts';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
	import { withToast } from '#lib/enhance.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.federations);
	const f = $derived(i.f);
	let target = $state<AdminFederation | null>(null);
	let open = $state(false);
	let kind = $state<'revoke' | 'pause' | 'resync'>('revoke');
	let busy = $state<string | null>(null);
	function ask(fd: AdminFederation, k: 'revoke' | 'pause' | 'resync') {
		target = fd;
		kind = k;
		open = true;
	}
	function href(mode: string | null): string {
		const q = new URLSearchParams();
		if (data.vault) q.set('cofre', data.vault);
		if (mode) q.set('modo', mode);
		const s = q.toString();
		return s ? `/federacoes?${s}` : '/federacoes';
	}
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
		{#if data.features?.trust}<a class="btn ghost" href="/federacoes/confianca">{i.t.nav.items.trust}</a>{/if}
	{/snippet}
</PageHeader>

{#if data.items.length > 0}
	<p class="muted">{fmt(t.activeNote, { n: f.formatInt(active) })}</p>
{/if}

<div class="toolbar">
	<nav class="segmented" aria-label={t.filterBy}>
		<a href={href(null)} aria-current={data.mode === null ? 'true' : undefined}>{t.filterAll}</a>
		<a href={href('replica')} aria-current={data.mode === 'replica' ? 'true' : undefined}>{t.modes.replica}</a>
		<a href={href('espelho')} aria-current={data.mode === 'mirror' ? 'true' : undefined}>{t.modes.mirror}</a>
	</nav>
</div>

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
						<th scope="col">{t.cols.mode}</th>
						<th scope="col">{t.cols.state}</th>
						<th scope="col" class="num">{t.cols.acked}</th>
						<th scope="col" class="num">{t.cols.pending}</th>
						<th scope="col">{t.cols.contact}</th>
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
							<td data-label={t.cols.mode}>{t.modes[fd.mode]}{#if fd.promotedAt} <span class="muted">· {t.promoted}</span>{/if}</td>
							<td data-label={t.cols.state}>
								<StatePill state={fd.status} />
								{#if fd.pausedAt && fd.status === 'active'}<StatePill state="paused" label={t.paused} />{/if}
								{#if fd.revokedAt}<span class="muted" title={f.formatDateTime(fd.revokedAt)}> {f.formatDate(fd.revokedAt)}</span>{/if}
							</td>
							<td data-label={t.cols.acked} class="num">{f.formatInt(fd.lastAckedSeq)}</td>
							<td data-label={t.cols.pending} class="num" class:warn={l !== null && l > 0 && fd.status === 'active'}>{l === null ? '—' : f.formatInt(l)}
								{#if fd.mode === 'mirror'}
									<span class="sub" class:warn={fd.lagSeq > 0}>{fmt(t.lagSeq, { n: f.formatInt(fd.lagSeq) })}</span>
									{#if fd.pendingDeletes > 0}
										<span class="sub warn" title={fd.oldestPendingDeleteAt ? fmt(t.pendingSince, { when: f.formatDateTime(fd.oldestPendingDeleteAt) }) : ''}>{fmt(t.pendingDeletes, { n: f.formatInt(fd.pendingDeletes) })}</span>
									{/if}
									{#if fd.backfill?.active}<span class="sub">{fmt(t.backfill, { synced: f.formatInt(fd.backfill.synced), total: f.formatInt(fd.backfill.total) })}</span>{/if}
									{#if fd.violations24h > 0}<span class="sub warn">{fmt(t.violations, { n: f.formatInt(fd.violations24h) })}</span>{/if}
									{#if fd.divergent24h > 0}<span class="sub warn">{fmt(t.divergent, { n: f.formatInt(fd.divergent24h) })}</span>{/if}
								{/if}</td>
							<td data-label={t.cols.contact} class="muted" title={f.formatDateTime(fd.lastContactAt)}>{fd.lastContactAt ? f.formatRelative(fd.lastContactAt) : '—'}</td>
							<td data-label={t.cols.created} class="muted">{f.formatDate(fd.createdAt)}</td>
							<td class="actions">
								{#if fd.status === 'active'}
									{#if fd.pausedAt}
										<form method="POST" action="?/resume" use:enhance={withToast({ pending: (on) => (busy = on ? fd.id : null) })}>
											<input type="hidden" name="federation" value={fd.id} />
											<button class="btn small" type="submit" data-key="e" data-confirm disabled={busy === fd.id}>{t.resume}</button>
										</form>
									{:else}
										<button class="btn small" type="button" data-opens-confirm onclick={() => ask(fd, 'pause')}>{t.pause}</button>
									{/if}
									{#if fd.mode === 'mirror' && fd.role === 'follower'}
										<button class="btn small" type="button" data-key="r" data-opens-confirm onclick={() => ask(fd, 'resync')}>{t.resync}</button>
									{/if}
									<button class="btn small danger" type="button" data-key="d" data-opens-confirm onclick={() => ask(fd, 'revoke')}>{t.revoke}</button>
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

{#if target && kind === 'pause'}
	<ConfirmDialog bind:open title={fmt(t.pauseDialog.title, { slug: target.vault.slug })} action="?/pause"
		fields={{ federation: target.id }} confirmLabel={t.pauseDialog.confirm}>
		<p>{t.pauseDialog.body}</p>
	</ConfirmDialog>
{:else if target && kind === 'resync'}
	<ConfirmDialog bind:open title={fmt(t.resyncDialog.title, { slug: target.vault.slug })} action="?/resync"
		fields={{ federation: target.id }} confirmLabel={t.resyncDialog.confirm}>
		<p>{t.resyncDialog.body}</p>
	</ConfirmDialog>
{:else if target}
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
	.sub {
		display: block;
		font-size: 0.78rem;
		color: var(--color-text-dim);
		font-weight: 400;
	}
	.sub.warn {
		color: var(--color-warning);
	}
	td.actions {
		white-space: nowrap;
	}
	td.warn {
		color: var(--color-warning);
		font-weight: 650;
	}
</style>
