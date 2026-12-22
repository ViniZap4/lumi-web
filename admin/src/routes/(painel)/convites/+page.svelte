<script lang="ts">
	import type { AdminInvite } from '#lib/admin.ts';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import FilterMenu from '#lib/components/FilterMenu.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Named from '#lib/components/Named.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import Row from '#lib/components/Row.svelte';
	import Rows from '#lib/components/Rows.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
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

<PageHeader title={t.title} subtitle={t.subtitle} />

<div class="toolbar">
	<FilterMenu label={t.filterBy} options={[{ label: t.valid, href: href('active'), on: data.state === 'active' }, { label: t.all, href: href('all'), on: data.state === 'all' }]} />
	{#if data.vault}<a class="btn ghost" href="/convites">{t.allVaults}</a>{/if}
</div>

<Panel id="invite-list" title={data.state === 'active' ? t.valid : t.all} count={data.items.length ? `${data.items.length}${data.next ? '+' : ''}` : undefined}>
	{#if data.items.length === 0}
		<p>{data.state === 'active' ? t.emptyActiveTitle : t.emptyTitle}. {t.emptyDesc}</p>
	{:else}
		<Rows cols={[t.cols.vault, t.cols.role, t.cols.state, t.cols.actions]} end="actions">
			{#each data.items as i (i.id)}
				{@const about = `${t.cols.created}: ${f.formatDate(i.createdAt)}`}
				<Row label={i.vault.name || i.vault.slug} {about} opens data-copy={i.id} title={about}
					actions={i.state === 'active' ? [{ label: t.revoke, key: 'd', danger: true, run: () => { target = i; open = true; } }] : []}>
					{#snippet icon()}<span class="glyph"><Icon name="book" /></span>{/snippet}
					<a class="row-link" href="/cofres/{i.vault.id}"><Named name={i.vault.name} id={i.vault.slug} /></a>{#if i.emailHint}<span class="sub line">{i.emailHint}</span>{/if}
					{#snippet value()}{i.role.name}{/snippet}
					{#snippet why()}{#if i.state !== 'active'}<StatePill state={i.state} />{' · '}{/if}{#if i.inviter.username}{t.cols.inviter}: <a href="/usuarios/{i.inviter.id}">{i.inviter.username}</a>{' · '}{/if}{t.cols.uses}: {fmt(t.usesOf, { used: f.formatInt(i.useCount), max: f.formatInt(i.maxUses) })} · <span title={f.formatDateTime(i.expiresAt)}>{t.cols.expires}: {f.formatRelative(i.expiresAt)}</span>{/snippet}
				</Row>
			{/each}
		</Rows>
	{/if}
	<Pager next={data.next} label={t.pagerLabel} />
</Panel>

{#if target}
	<ConfirmDialog bind:open title={fmt(t.dialog.title, { slug: target.vault.slug })} action="?/revoke" fields={{ invite: target.id }}
		confirmLabel={t.dialog.confirm} danger>
		<p>{fmt(t.dialog.body, { role: target.role.name, left: f.plural(t.dialog.uses, target.maxUses - target.useCount) })}</p>
	</ConfirmDialog>
{/if}
