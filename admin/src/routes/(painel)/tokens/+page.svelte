<script lang="ts">
	import { type AdminToken, credentialLabel } from '#lib/admin.ts';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
	import { daysUntil, shortId } from '#lib/format.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { parts } from '#lib/i18n/slots.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.tokens);
	const f = $derived(i.f);
	let target = $state<AdminToken | null>(null);
	let open = $state(false);
</script>

<svelte:head>
	<title>{t.pageTitle} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle} />

<div class="table-card">
	{#if data.items.length === 0}
		<EmptyState icon="key" title={t.emptyTitle} />
	{:else}
		<div class="table-scroll">
			<table class="table">
				<thead>
					<tr>
						<th scope="col">{t.cols.name}</th>
						<th scope="col">{t.cols.state}</th>
						<th scope="col">{t.cols.lastUsed}</th>
						<th scope="col">{t.cols.expires}</th>
						<th scope="col">{t.cols.created}</th>
						<th scope="col"><span class="sr-only">{t.cols.actions}</span></th>
					</tr>
				</thead>
				<tbody>
					{#each data.items as tk (tk.id)}
						{@const soon = tk.state === 'active' && daysUntil(tk.expiresAt) < 7}
						<tr class:dim={tk.state !== 'active'} data-copy={tk.id}>
							<td class="primary">
								{#if tk.kind === 'session'}
									<span class="name"><Icon name="users" size={15} /> <strong>{tk.user?.username ?? '—'}</strong> <span class="muted">{t.session}</span></span>
								{:else}
									<span class="name"><Icon name="key" size={15} /> <strong>{tk.name}</strong> <span class="muted">{t.token}</span></span>
								{/if}
								<span class="muted mono" title={tk.id}>{shortId(tk.id)}</span>
								{#if tk.current}<StatePill state="active" label={t.thisPanel} />{/if}
							</td>
							<td data-label={t.cols.state}>
								<StatePill state={tk.state} />
								{#if tk.revokedAt}<span class="muted" title={f.formatDateTime(tk.revokedAt)}> {f.formatDate(tk.revokedAt)}</span>{/if}
							</td>
							<td data-label={t.cols.lastUsed} title={f.formatDateTime(tk.lastUsedAt)}>{f.formatRelative(tk.lastUsedAt)}</td>
							<td data-label={t.cols.expires} title={f.formatDateTime(tk.expiresAt)} class:warn={soon}>{f.formatRelative(tk.expiresAt)}</td>
							<td data-label={t.cols.created} class="muted">{f.formatDate(tk.createdAt)}</td>
							<td class="actions">
								{#if tk.state === 'active'}
									<button class="btn small danger" type="button" data-key="d" data-opens-confirm onclick={() => { target = tk; open = true; }}>{t.revoke}</button>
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

<section class="card">
	<h2>{t.create.title}</h2>
	<p>
		{#each parts(t.create.body) as part, k (k)}{#if 'text' in part}{part.text}{:else}<strong>{t.create.strong}</strong>{/if}{/each}
	</p>
	<pre class="cmd">{t.create.cmd}</pre>
	<p class="hint">
		{#each parts(t.create.hint) as part, k (k)}{#if 'text' in part}{part.text}{:else}<code>{part.slot === 'a' ? '720h' : part.slot === 'b' ? '90m' : '30d'}</code>{/if}{/each}
	</p>
</section>

{#if target}
	{@const session = target.kind === 'session'}
	<ConfirmDialog bind:open title={session ? fmt(t.dialog.sessionTitle, { label: credentialLabel(target) }) : fmt(t.dialog.tokenTitle, { name: target.name })}
		action="?/revoke" fields={{ token: target.id }} confirmLabel={session ? t.dialog.endConfirm : t.dialog.revokeConfirm} danger
		requireText={credentialLabel(target)}
		requireLabel={session ? t.dialog.typeSession : t.dialog.typeToken}>
		{#if target.current}
			<div class="banner alert"><p>{t.dialog.current}</p></div>
		{/if}
		{#if session}
			<p>{t.dialog.sessionBody}</p>
		{:else}
			<p>{t.dialog.tokenBody}</p>
		{/if}
	</ConfirmDialog>
{/if}

<style>
	.name {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		margin-right: 0.4rem;
	}
	td.warn {
		color: var(--color-warning);
		font-weight: 650;
	}
</style>
