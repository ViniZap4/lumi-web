<script lang="ts">
	import type { AdminInvite } from '#lib/admin.ts';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
	import { shortId } from '#lib/format.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const L = i18n();
	const t = $derived(L.t.invites);
	const f = $derived(L.f);
	let target = $state<AdminInvite | null>(null);
	let open = $state(false);

	function href(state: 'active' | 'all'): string {
		const q = new URLSearchParams();
		if (data.vault) q.set('cofre', data.vault);
		if (state === 'all') q.set('estado', 'todos');
		const s = q.toString();
		return s ? `/convites?${s}` : '/convites';
	}
</script>

<svelte:head>
	<title>{t.title} · {L.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle} />

<div class="toolbar">
	<nav class="segmented" aria-label={t.filterBy}>
		<a href={href('active')} aria-current={data.state === 'active' ? 'true' : undefined}>{t.valid}</a>
		<a href={href('all')} aria-current={data.state === 'all' ? 'true' : undefined}>{t.all}</a>
	</nav>
	{#if data.vault}<a class="btn ghost" href="/convites">{t.allVaults}</a>{/if}
</div>

<div class="table-card">
	{#if data.items.length === 0}
		<EmptyState icon="mail" title={data.state === 'active' ? t.emptyActiveTitle : t.emptyTitle}
			description={t.emptyDesc} />
	{:else}
		<div class="table-scroll">
			<table class="table">
				<thead>
					<tr>
						<th scope="col">{t.cols.vault}</th>
						<th scope="col">{t.cols.role}</th>
						<th scope="col">{t.cols.inviter}</th>
						<th scope="col">{t.cols.state}</th>
						<th scope="col" class="num">{t.cols.uses}</th>
						<th scope="col">{t.cols.expires}</th>
						<th scope="col">{t.cols.created}</th>
						<th scope="col"><span class="sr-only">{t.cols.actions}</span></th>
					</tr>
				</thead>
				<tbody>
					{#each data.items as i (i.id)}
						<tr class:dim={i.state !== 'active'} data-copy={i.id}>
							<td class="primary">
								<a class="row-link" href="/cofres/{i.vault.id}">
									<span class="mono">{i.vault.slug}</span>
									<span class="sub mono" title={t.hashTitle}>#{shortId(i.id)}{i.emailHint ? ` · ${i.emailHint}` : ''}</span>
								</a>
							</td>
							<td data-label={t.cols.role}>{i.role.name}</td>
							<td data-label={t.cols.inviter}>{#if i.inviter.username}<a href="/usuarios/{i.inviter.id}">{i.inviter.username}</a>{:else}<span class="muted">—</span>{/if}</td>
							<td data-label={t.cols.state}><StatePill state={i.state} /></td>
							<td data-label={t.cols.uses} class="num">{fmt(t.usesOf, { used: f.formatInt(i.useCount), max: f.formatInt(i.maxUses) })}</td>
							<td data-label={t.cols.expires} title={f.formatDateTime(i.expiresAt)}>{f.formatRelative(i.expiresAt)}</td>
							<td data-label={t.cols.created} class="muted">{f.formatDate(i.createdAt)}</td>
							<td class="actions">
								{#if i.state === 'active'}
									<button class="btn small danger" type="button" data-key="d" data-opens-confirm onclick={() => { target = i; open = true; }}>{t.revoke}</button>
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
	<ConfirmDialog bind:open title={fmt(t.dialog.title, { slug: target.vault.slug })} action="?/revoke" fields={{ invite: target.id }}
		confirmLabel={t.dialog.confirm} danger>
		<p>{fmt(t.dialog.body, { role: target.role.name, left: f.plural(t.dialog.uses, target.maxUses - target.useCount) })}</p>
	</ConfirmDialog>
{/if}
