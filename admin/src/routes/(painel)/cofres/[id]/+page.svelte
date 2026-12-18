<script lang="ts">
	import type { AdminFederation, AdminInvite } from '#lib/admin.ts';
	import AuditFeed from '#lib/components/AuditFeed.svelte';
	import BookAccess from '#lib/components/BookAccess.svelte';
	import Avatar from '#lib/components/Avatar.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import FolderRules from '#lib/components/FolderRules.svelte';
	import { isMirror } from '#lib/folders.ts';
	import Icon from '#lib/components/Icon.svelte';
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

<nav class="crumbs" aria-label={t.crumbs}>
	<a href="/cofres">{L.t.vaults.title}</a> <Icon name="chevron" size={14} /> <span aria-current="page">{v.slug}</span>
</nav>

<header class="head">
	<span class="glyph"><Icon name="vault" size={24} /></span>
	<div class="who">
		<h1>{v.name || v.slug}</h1>
		<p class="row">
			<span class="mono">{v.slug}</span>
			<span class="muted">{t.owner} <a href="/usuarios/{v.owner.id}">{v.owner.username || '—'}</a></span>
			<span class="muted">{fmt(t.createdOn, { date: f.formatDate(v.createdAt) })}</span>
			{#if v.federation}<StatePill state="active" label={fmt(t.federated, { role: roles[v.federation.role] })} />{/if}
		</p>
	</div>
	<button class="btn danger solid" type="button" data-key="d" data-opens-confirm onclick={() => (deleteOpen = true)}><Icon name="trash" size={16} /> {t.deleteBtn}</button>
</header>

<div class="facts-grid">
	<div class="fact"><span class="k">{t.facts.notes}</span><span class="v">{f.formatInt(v.notes)}</span></div>
	<div class="fact"><span class="k">{t.facts.size}</span><span class="v">{f.formatBytes(v.crdtBytes)}</span></div>
	<div class="fact"><span class="k">{t.facts.members}</span><span class="v">{f.formatInt(v.members)}{#if v.federatedMembers}<small>&nbsp;{fmt(t.facts.federatedMembers, { n: f.formatInt(v.federatedMembers) })}</small>{/if}</span></div>
	<div class="fact"><span class="k">{t.facts.lastChange}</span><span class="v" title={f.formatDateTime(v.lastChangeAt)}>{v.lastChangeAt ? f.formatRelative(v.lastChangeAt) : '—'}</span></div>
	<div class="fact"><span class="k">{t.facts.seq}</span><span class="v mono">#{f.formatInt(v.headSeq)}</span></div>
	<div class="fact"><span class="k">{t.facts.invites}</span><span class="v">{f.formatInt(v.invitesActive)}</span></div>
</div>

{#if data.enterprise}
	<BookAccess vault={v} grants={data.enterprise.grants} groups={data.enterprise.groups}
		roles={data.roles.map((r) => ({ id: r.id, name: r.name }))} person={data.enterprise.person} />
{/if}

<FolderRules folders={data.folders} users={userNames} groups={groupNames} vault={{ slug: data.vault.slug, kind: data.vault.kind, mirror: isMirror(data.vault) }} />

<div class="grid-2">
	<div>
		<section class="block">
			<h2>{t.members.title}</h2>
			<div class="table-card">
				{#if data.members.length === 0}
					<EmptyState icon="users" title={t.members.empty} />
				{:else}
					<table class="table">
						<thead><tr><th scope="col">{t.members.person}</th><th scope="col">{t.members.role}</th><th scope="col">{t.members.joined}</th></tr></thead>
						<tbody>
							{#each data.members as m (m.user.id)}
								<tr>
									<td class="primary">
										<a class="row-link" href="/usuarios/{m.user.id}">
											<Avatar name={m.displayName || m.user.username} size={28} />
											<span>{m.user.username}{#if m.displayName}<span class="sub">{m.displayName}</span>{/if}</span>
										</a>
									</td>
									<td data-label={t.members.role}>
										{m.role.name}
										{#if m.owner}<StatePill state="active" label={t.ownerPill} />{/if}
									</td>
									<td data-label={t.members.joined} class="muted">{f.formatDate(m.joinedAt)}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				{/if}
			</div>
			{#if data.roles.length > 0}
				<ul class="roles" aria-label={t.members.rolesLabel}>
					{#each data.roles as r (r.id)}
						<li title={r.seed ? t.members.seedRole : t.members.customRole}>
							<strong>{r.name}</strong> <span class="muted">{f.formatInt(r.members)}</span>{#if !r.seed}<span class="custom">{t.members.custom}</span>{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</section>

		<section class="block">
			<h2>{t.invites.title}</h2>
			<div class="table-card">
				{#if data.invites === null}
					<p class="muted pad">{t.invites.unavailable}</p>
				{:else if activeInvites.length === 0 && otherInvites.length === 0}
					<EmptyState icon="mail" title={t.invites.emptyTitle} description={t.invites.emptyDesc} />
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
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 1rem 1.25rem;
		margin: 0.5rem 0 1.25rem;
	}
	.glyph {
		display: grid;
		place-items: center;
		width: 56px;
		height: 56px;
		border-radius: 14px;
		background: var(--soft-secondary);
		color: var(--color-secondary);
	}
	.who {
		flex: 1 1 16rem;
		min-width: 0;
	}
	.who h1 {
		margin: 0 0 0.3rem;
	}
	.who p {
		margin: 0;
	}
	.facts-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr));
		gap: 0.6rem;
		margin-bottom: 1.25rem;
	}
	.fact {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		padding: 0.75rem 0.9rem;
		border: 1px solid var(--color-border);
		border-radius: var(--radius);
		background: var(--color-surface);
	}
	.fact .k {
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--color-text-dim);
	}
	.fact .v {
		font-weight: 650;
	}
	.fact small {
		font-weight: 400;
		color: var(--color-text-dim);
	}
	.roles {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		margin: -0.4rem 0 0;
		padding: 0;
		list-style: none;
		font-size: 0.85rem;
	}
	.roles li {
		padding: 0.15rem 0.6rem;
		border: 1px solid var(--color-border);
		border-radius: 999px;
		background: var(--color-surface);
	}
	.custom {
		margin-left: 0.35rem;
		color: var(--color-secondary);
		font-size: 0.75rem;
	}
	.url {
		overflow-wrap: anywhere;
	}
	.pad {
		padding: 1rem;
		margin: 0;
	}
</style>
