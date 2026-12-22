<script lang="ts">
	import { enhance } from '$app/forms';
	import type { AdminFederation } from '#lib/admin.ts';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import FilterMenu from '#lib/components/FilterMenu.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import Row from '#lib/components/Row.svelte';
	import Rows from '#lib/components/Rows.svelte';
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

<PageHeader title={t.title} subtitle={t.subtitle}>
	{#snippet actions()}
		{#if data.vault}<a class="btn ghost" href="/federacoes">{t.showAll}</a>{/if}
	{/snippet}
</PageHeader>

<div class="toolbar">
	<FilterMenu label={t.filterBy} options={[
		{ label: t.filterAll, href: href(null), on: data.mode === null },
		{ label: t.modes.replica, href: href('replica'), on: data.mode === 'replica' },
		{ label: t.modes.mirror, href: href('espelho'), on: data.mode === 'mirror' }
	]} />
</div>

<Panel id="federation-list" title={t.list} count={data.items.length ? `${data.items.length}${data.next ? '+' : ''}` : undefined}>
	{#if data.items.length === 0}
		<p>{t.emptyTitle}. {t.emptyDesc}</p>
	{:else}
		<p>{f.plural(t.activeNote, active)} {t.pendingNote}</p>
		<Rows shape="say">
			{#each data.items as fd (fd.id)}
				{@const l = lag(fd)}
				{@const on = fd.status === 'active'}
				<Row label={fd.vault.slug} opens data-copy={fd.id} actions={on ? [
					...(fd.pausedAt ? [] : [{ label: t.pause, run: () => ask(fd, 'pause') }]),
					...(fd.mode === 'mirror' && fd.role === 'follower' ? [{ label: t.resync, key: 'r', run: () => ask(fd, 'resync') }] : []),
					{ label: t.revoke, key: 'd', danger: true, run: () => ask(fd, 'revoke') }
				] : []}>
					{#snippet icon()}<span class="glyph"><Icon name="book" /></span>{/snippet}
					<a class="row-link mono" href="/cofres/{fd.vault.id}">{fd.vault.slug}</a>
					<StatePill state={fd.status} />{#if fd.pausedAt && on}<StatePill state="paused" label={t.paused} />{/if}{#if fd.revokedAt}<span class="sub" title={f.formatDateTime(fd.revokedAt)}> {f.formatDate(fd.revokedAt)}</span>{/if}
					<span class="sub line">{roles[fd.role]} · {t.modes[fd.mode]}{#if fd.promotedAt}{' · '}{t.promoted}{/if} · <span class="mono">{fd.peerUrl}</span></span>
					<span class="sub line"><span title={f.formatDateTime(fd.lastContactAt)}>{t.cols.contact}: {fd.lastContactAt ? f.formatRelative(fd.lastContactAt) : '—'}</span> · {t.cols.acked}: {f.formatInt(fd.lastAckedSeq)}{#if l !== null}{' · '}<span class:warn={l > 0 && on}>{t.cols.pending}: {f.formatInt(l)}</span>{/if} · {t.cols.created}: {f.formatDate(fd.createdAt)}</span>
					{#if fd.mode === 'mirror'}
						<span class="sub line"><span class:warn={fd.lagSeq > 0}>{fmt(t.lagSeq, { n: f.formatInt(fd.lagSeq) })}</span>{#if fd.pendingDeletes > 0}{' · '}<span class="warn">{f.plural(t.pendingDeletes, fd.pendingDeletes)}{#if fd.oldestPendingDeleteAt}{' ('}{fmt(t.pendingSince, { when: f.formatDateTime(fd.oldestPendingDeleteAt) })}){/if}</span>{/if}{#if fd.backfill?.active}{' · '}{fmt(t.backfill, { synced: f.formatInt(fd.backfill.synced), total: f.formatInt(fd.backfill.total) })}{/if}{#if fd.violations24h > 0}{' · '}<span class="warn">{f.plural(t.violations, fd.violations24h)}</span>{/if}{#if fd.divergent24h > 0}{' · '}<span class="warn">{f.plural(t.divergent, fd.divergent24h)}</span>{/if}</span>
					{/if}
					{#snippet end()}
						{#if on && fd.pausedAt}
							<form method="POST" action="?/resume" use:enhance={withToast({ pending: (now) => (busy = now ? fd.id : null) })}>
								<input type="hidden" name="federation" value={fd.id} />
								<button class="btn small" type="submit" data-key="e" data-confirm="tap" disabled={busy === fd.id}>{t.resume}</button>
							</form>
						{/if}
					{/snippet}
				</Row>
			{/each}
		</Rows>
	{/if}
	<Pager next={data.next} label={t.pagerLabel} />
</Panel>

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
	.warn {
		color: var(--color-warning);
	}
</style>
