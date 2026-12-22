<script lang="ts">
	import { type AdminToken, credentialLabel } from '#lib/admin.ts';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import Row from '#lib/components/Row.svelte';
	import Rows from '#lib/components/Rows.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
	import { daysUntil } from '#lib/format.ts';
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

<PageHeader title={t.title} subtitle={t.subtitle} />

<Panel id="token-list" title={t.list} count={data.items.length ? `${data.items.length}${data.next ? '+' : ''}` : undefined}>
	{#if data.items.length === 0}
		<p>{t.emptyTitle}</p>
	{:else}
		<Rows cols={[t.cols.name, t.cols.state, t.cols.lastUsed, t.cols.actions]} end="actions">
			{#each data.items as tk (tk.id)}
				{@const soon = tk.state === 'active' && daysUntil(tk.expiresAt) < 7}
				{@const about = `${t.cols.created}: ${f.formatDate(tk.createdAt)} · ${tk.id}`}
				<Row label={credentialLabel(tk)} {about} data-copy={tk.id} title={about}
					actions={tk.state === 'active' ? [{ label: t.revoke, key: 'd', danger: true, run: () => { target = tk; open = true; } }] : []}>
					{#snippet icon()}<span class="glyph"><Icon name={tk.kind === 'session' ? 'user' : 'key'} /></span>{/snippet}
					{tk.kind === 'session' ? (tk.user?.username ?? '—') : tk.name} <span class="sub">{tk.kind === 'session' ? t.session : t.token}{#if tk.current}{' · '}{t.thisPanel}{/if}</span>
					{#snippet value()}<StatePill state={tk.state} />{#if tk.revokedAt}<span class="sub" title={f.formatDateTime(tk.revokedAt)}> {f.formatDate(tk.revokedAt)}</span>{/if}{/snippet}
					{#snippet why()}<span title={f.formatDateTime(tk.lastUsedAt)}>{t.cols.lastUsed}: {f.formatRelative(tk.lastUsedAt)}</span> · <span class:warn={soon} title={f.formatDateTime(tk.expiresAt)}>{t.cols.expires}: {f.formatRelative(tk.expiresAt)}</span>{/snippet}
				</Row>
			{/each}
		</Rows>
	{/if}
	<Pager next={data.next} label={t.pagerLabel} />
</Panel>

<Panel id="token-create" title={t.create.title}>
	<p>
		{#each parts(t.create.body) as part, k (k)}{#if 'text' in part}{part.text}{:else}<strong>{t.create.strong}</strong>{/if}{/each}
	</p>
	<div class="panel-in"><pre class="cmd">{t.create.cmd}</pre></div>
	<p>
		{#each parts(t.create.hint) as part, k (k)}{#if 'text' in part}{part.text}{:else}<code>{part.slot === 'a' ? '720h' : part.slot === 'b' ? '90m' : '30d'}</code>{/if}{/each}
	</p>
</Panel>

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
	.warn {
		color: var(--color-warning);
	}
</style>
