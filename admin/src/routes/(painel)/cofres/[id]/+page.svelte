<script lang="ts">
	import type { AdminFederation, AdminInvite } from '#lib/admin.ts';
	import AuditFeed from '#lib/components/AuditFeed.svelte';
	import BookAccess from '#lib/components/BookAccess.svelte';
	import BookPeople from '#lib/components/BookPeople.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import FolderRules from '#lib/components/FolderRules.svelte';
	import { isMirror } from '#lib/folders.ts';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
	import { shortId } from '#lib/format.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const L = i18n();
	const t = $derived(L.t.vaults.detail);
	const f = $derived(L.f);
	const v = $derived(data.vault);
	const roles = $derived(L.t.vaults.roles);

	let deleteOpen = $state(false);
	let invite = $state<AdminInvite | null>(null);
	let inviteOpen = $state(false);
	let fed = $state<AdminFederation | null>(null);
	let fedOpen = $state(false);

	// Names the page already loaded, for the folder subjects; anything else shows as a short id.
	const userNames = $derived(new Map(data.members.map((m) => [m.user.id, m.user.username])));
	const groupNames = $derived(new Map((data.enterprise?.groups ?? []).map((g) => [g.id, g.name])));

	const activeInvites = $derived((data.invites ?? []).filter((i) => i.state === 'active'));
	const otherInvites = $derived((data.invites ?? []).filter((i) => i.state !== 'active').slice(0, 10));
</script>

<svelte:head>
	<title>{fmt(t.pageTitle, { slug: v.slug })} · {L.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader title={v.name || v.slug} id={v.name ? v.slug : undefined} back={{ href: '/cofres', label: L.t.vaults.title }}>
	{#snippet meta()}
		<p class="meta">
			{t.owner} <a href="/usuarios/{v.owner.id}">{v.owner.username || '—'}</a> · {fmt(t.createdOn, { date: f.formatDate(v.createdAt) })}{#if v.federation}
				· {fmt(t.federated, { role: roles[v.federation.role] })}{/if}
		</p>
	{/snippet}
	{#snippet actions()}
		<button class="btn danger" type="button" data-key="d" data-opens-confirm onclick={() => (deleteOpen = true)}>{t.deleteBtn} <kbd aria-hidden="true">d</kbd></button>
	{/snippet}
</PageHeader>

<div class="facts-grid">
	<div class="fact"><span class="k">{t.facts.notes}</span><span class="v">{f.formatInt(v.notes)}</span></div>
	<div class="fact"><span class="k">{t.facts.size}</span><span class="v">{f.formatBytes(v.crdtBytes)}</span></div>
	<div class="fact"><span class="k">{t.facts.members}</span><span class="v">{f.formatInt(v.members)}{#if v.federatedMembers}<small>&nbsp;{fmt(t.facts.federatedMembers, { n: f.formatInt(v.federatedMembers) })}</small>{/if}</span></div>
	<div class="fact"><span class="k">{t.facts.lastChange}</span><span class="v" title={f.formatDateTime(v.lastChangeAt)}>{v.lastChangeAt ? f.formatRelative(v.lastChangeAt) : '—'}</span></div>
	<div class="fact"><span class="k">{t.facts.seq}</span><span class="v mono">#{f.formatInt(v.headSeq)}</span></div>
	<div class="fact"><span class="k">{t.facts.invites}</span><span class="v">{f.formatInt(v.invitesActive)}</span></div>
</div>

<BookPeople vault={v} members={data.members} roles={data.roles} grants={data.enterprise?.grants ?? null} grantsFailed={data.enterprise?.grantsFailed ?? false}
	groups={data.enterprise?.groups ?? []} matrix={data.matrix} names={new Map(data.names)} disabled={new Set(data.disabled)} self={data.self} />

{#if data.enterprise}
	<BookAccess vault={v} groups={data.enterprise.groups} />
{/if}

<FolderRules folders={data.folders} users={userNames} groups={groupNames} vault={{ slug: data.vault.slug, kind: data.vault.kind, mirror: isMirror(data.vault) }} />

<div class="grid-2">
	<div>
		<section class="block">
			<h2>{t.invites.title}</h2>
			<div class="table-card">
				{#if data.invites === null}
					<p class="muted pad">{t.invites.unavailable}</p>
				{:else if activeInvites.length === 0 && otherInvites.length === 0}
					<EmptyState title={t.invites.emptyTitle} description={t.invites.emptyDesc} />
				{:else}
					<table class="table">
						<thead><tr><th scope="col">{t.invites.invite}</th><th scope="col">{t.invites.state}</th><th scope="col" class="num">{t.invites.uses}</th><th scope="col">{t.invites.expires}</th><th scope="col"><span class="sr-only">{t.invites.actions}</span></th></tr></thead>
						<tbody>
							{#each [...activeInvites, ...otherInvites] as i (i.id)}
								<tr class:dim={i.state !== 'active'}>
									<td class="primary">
										<span class="mono" title={t.invites.hashTitle}>{shortId(i.id)}</span>
										<span class="muted">{fmt(t.invites.roleBy, { role: i.role.name, user: i.inviter.username || '—' })}</span>
									</td>
									<td data-label={t.invites.state}><StatePill state={i.state} /></td>
									<td data-label={t.invites.uses} class="num">{fmt(t.invites.usesOf, { used: f.formatInt(i.useCount), max: f.formatInt(i.maxUses) })}</td>
									<td data-label={t.invites.expires} title={f.formatDateTime(i.expiresAt)}>{f.formatRelative(i.expiresAt)}</td>
									<td class="actions">
										{#if i.state === 'active'}
											<button class="btn small danger" type="button" data-key="d" data-opens-confirm onclick={() => { invite = i; inviteOpen = true; }}>{t.invites.revoke}</button>
										{/if}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				{/if}
			</div>
		</section>

		{#if data.federations.length > 0}
			<section class="block">
				<h2>{t.federations.title}</h2>
				<div class="table-card">
					<table class="table">
						<thead><tr><th scope="col">{t.federations.peer}</th><th scope="col">{t.federations.role}</th><th scope="col">{t.federations.state}</th><th scope="col" class="num">{t.federations.seq}</th><th scope="col"><span class="sr-only">{t.federations.actions}</span></th></tr></thead>
						<tbody>
							{#each data.federations as fl (fl.id)}
								<tr class:dim={fl.status !== 'active'}>
									<td class="primary url">{fl.peerUrl}</td>
									<td data-label={t.federations.role}>{roles[fl.role]}</td>
									<td data-label={t.federations.state}><StatePill state={fl.status} /></td>
									<td data-label={t.federations.seq} class="num">{f.formatInt(fl.lastAckedSeq)}{fl.controlSeq !== null ? ` / ${f.formatInt(fl.controlSeq)}` : ''}</td>
									<td class="actions">
										{#if fl.status === 'active'}
											<button class="btn small danger" type="button" data-key="d" data-opens-confirm onclick={() => { fed = fl; fedOpen = true; }}>{t.federations.revoke}</button>
										{/if}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			</section>
		{/if}
	</div>

	<section class="card">
		<div class="card-head">
			<h2>{t.activity.title}</h2>
			<a href="/auditoria?cofre={v.id}">{t.activity.openIn}</a>
		</div>
		{#if data.activity === null}
			<p class="muted">{t.activity.unavailable}</p>
		{:else}
			<AuditFeed entries={data.activity} empty={t.activity.empty} />
		{/if}
	</section>
</div>

<ConfirmDialog bind:open={deleteOpen} title={fmt(t.delete.title, { slug: v.slug })} action="?/delete" confirmLabel={t.delete.confirm}
	danger requireText={v.slug} requireLabel={t.delete.typeLabel}>
	<p>
		{fmt(t.delete.body, { notes: f.plural(t.delete.notes, v.notes), members: f.plural(t.delete.membersCount, v.members) })}
	</p>
</ConfirmDialog>

{#if invite}
	<ConfirmDialog bind:open={inviteOpen} title={fmt(t.revokeInvite.title, { id: shortId(invite.id) })} action="?/revokeInvite"
		fields={{ invite: invite.id }} confirmLabel={t.revokeInvite.confirm} danger>
		<p>{t.revokeInvite.body}</p>
	</ConfirmDialog>
{/if}

{#if fed}
	<ConfirmDialog bind:open={fedOpen} title={fmt(t.revokeFederation.title, { peer: fed.peerUrl })} action="?/revokeFederation"
		fields={{ federation: fed.id }} confirmLabel={t.revokeFederation.confirm} danger requireText={v.slug}
		requireLabel={t.delete.typeLabel}>
		<p>{t.revokeFederation.body}</p>
	</ConfirmDialog>
{/if}

<style>
	.meta {
		margin: 0.2rem 0 0;
		color: var(--color-text-dim);
	}
	.meta a {
		color: inherit;
	}
	.url {
		overflow-wrap: anywhere;
	}
	.pad {
		padding: 0.5rem 10px;
		margin: 0;
	}
</style>
