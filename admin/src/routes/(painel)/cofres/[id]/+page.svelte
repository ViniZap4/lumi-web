<script lang="ts">
	import type { AdminFederation, AdminInvite } from '#lib/admin.ts';
	import AuditFeed from '#lib/components/AuditFeed.svelte';
	import BookAccess from '#lib/components/BookAccess.svelte';
	import BookPeople from '#lib/components/BookPeople.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import Disc from '#lib/components/Disc.svelte';
	import FolderRules from '#lib/components/FolderRules.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { isMirror } from '#lib/folders.ts';
	import MoreMenu, { type MoreItem } from '#lib/components/MoreMenu.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import Row from '#lib/components/Row.svelte';
	import Rows from '#lib/components/Rows.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
	import { shortId } from '#lib/format.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import { withQuery } from '#lib/panes.ts';
	import { bookOffers } from '#lib/members.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const L = i18n();
	const t = $derived(L.t.vaults.detail);
	const f = $derived(L.f);
	const v = $derived(data.vault);
	const roles = $derived(L.t.vaults.roles);

	let deleteOpen = $state(false);
	let giveOpen = $state(false);
	let joinOpen = $state(false);
	let kindOpen = $state(false);
	let roOpen = $state(false);
	const offers = $derived(bookOffers({ vault: v, members: data.members, roles: data.roles, matrix: data.matrix, self: data.self }));
	const more = $derived.by((): MoreItem[] => {
		const access = t.access;
		const out: MoreItem[] = [];
		if (offers.join) out.push({ label: access.selfAdd, run: () => (joinOpen = true) });
		if (data.enterprise && v.kind !== 'personal') {
			if (v.federation === null) out.push({ label: access.changeKind, hint: v.kind ? L.t.vaults.kinds[v.kind] : undefined, run: () => (kindOpen = true) });
			out.push({ label: v.readOnly ? access.readOnlyClear : access.readOnlySet, run: () => (roOpen = true) });
		}
		return [...out, { label: t.deleteBtn, key: 'd', danger: true, run: () => (deleteOpen = true) }];
	});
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

<PageHeader title={v.name || v.slug} back={{ href: withQuery('/cofres', data.shelf.query), label: L.t.vaults.title }}>
	{#snippet lead()}<Disc big square icon="book" />{/snippet}
	{#snippet meta()}
		<p>
			{#if v.name}<span class="mono">{v.slug}</span>{' · '}{/if}
			{#if v.group}{t.ofGroup} <a href="/grupos/{v.group.id}">{v.group.name}</a>{' · '}{:else if v.kind}{L.t.vaults.kinds[v.kind]}{' · '}{/if}
			{#if !data.members.some((m) => m.user.id === v.owner.id)}{t.responsible} <a href="/usuarios/{v.owner.id}">{v.owner.username || '—'}</a>{' · '}{/if}
			{fmt(t.state, {
				notes: f.plural(t.delete.notes, v.notes), size: f.formatBytes(v.crdtBytes),
				change: v.lastChangeAt ? fmt(t.changed, { when: f.formatRelative(v.lastChangeAt) }) : '', date: f.formatDate(v.createdAt)
			})}
			{#if v.federation}{' · '}{fmt(t.federated, { role: roles[v.federation.role] })}{#if v.federation.mode === 'mirror'}, {L.t.vaults.badges.mirror}{/if}{#if v.federation.publish}, {L.t.vaults.badges.publish}{/if}{/if}
			{#if v.readOnly}{' · '}<strong>{t.readOnly}</strong>{/if}
		</p>
	{/snippet}
	{#snippet actions()}
		{#if offers.person || offers.grant}
			<button class="btn primary" type="button" data-key="a" data-opens-confirm onclick={() => (giveOpen = true)}>{L.t.members.giveAccess}</button>
		{/if}
		<MoreMenu label={fmt(t.more, { name: v.name || v.slug })} items={more} />
	{/snippet}
</PageHeader>

<BookPeople vault={v} members={data.members} roles={data.roles} grants={data.enterprise?.grants ?? null} grantsFailed={data.enterprise?.grantsFailed ?? false}
	groups={data.enterprise?.groups ?? []} matrix={data.matrix} names={new Map(data.names)} disabled={new Set(data.disabled)} self={data.self} bind:giveOpen bind:joinOpen />

{#if data.enterprise}
	<BookAccess vault={v} groups={data.enterprise.groups} bind:kindOpen bind:roOpen />
{/if}

<FolderRules folders={data.folders} users={userNames} groups={groupNames} vault={{ slug: data.vault.slug, kind: data.vault.kind, mirror: isMirror(data.vault) }} />

<Panel id="book-invites" title={t.invites.title}>
	{#if data.invites === null}
		<p>{t.invites.unavailable}</p>
	{:else if activeInvites.length === 0 && otherInvites.length === 0}
		<p>{t.invites.emptyTitle}. {t.invites.emptyDesc}</p>
	{:else}
		<Rows cols={[t.invites.invite, t.invites.uses, t.invites.expires, t.invites.actions]} end="actions">
			{#each [...activeInvites, ...otherInvites] as i (i.id)}
				<Row label={i.role.name} data-copy={i.id} actions={i.state === 'active' ? [{ label: t.invites.revoke, key: 'd', danger: true, run: () => { invite = i; inviteOpen = true; } }] : []}>
					{#snippet icon()}<span class="glyph"><Icon name="link" /></span>{/snippet}
					{i.role.name}
					{#snippet value()}{fmt(t.invites.usesOf, { used: f.formatInt(i.useCount), max: f.formatInt(i.maxUses) })}{/snippet}
					{#snippet why()}
						{#if i.state === 'active'}<span title={f.formatDateTime(i.expiresAt)}>{fmt(t.invites.until, { when: f.formatRelative(i.expiresAt) })}</span>{:else}<StatePill state={i.state} />{/if}
						· {fmt(t.invites.by, { user: i.inviter.username || '—' })}
					{/snippet}
				</Row>
			{/each}
		</Rows>
	{/if}
</Panel>

{#if data.federations.length > 0}
	<Panel id="book-federations" title={t.federations.title}>
		<Rows cols={[t.federations.peer, t.federations.role, t.federations.state, t.federations.actions]} end="actions">
			{#each data.federations as fl (fl.id)}
				<Row label={fl.peerUrl} data-copy={fl.id} actions={fl.status === 'active' ? [{ label: t.federations.revoke, key: 'd', danger: true, run: () => { fed = fl; fedOpen = true; } }] : []}>
					{#snippet icon()}<span class="glyph"><Icon name="server" /></span>{/snippet}
					{fl.peerUrl}
					{#snippet value()}{roles[fl.role]}{/snippet}
					{#snippet why()}<StatePill state={fl.status} /> · {t.federations.seq} {f.formatInt(fl.lastAckedSeq)}{fl.controlSeq !== null ? ` / ${f.formatInt(fl.controlSeq)}` : ''}{/snippet}
				</Row>
			{/each}
		</Rows>
	</Panel>
{/if}

<Panel id="book-activity" title={t.activity.title} link={{ href: `/auditoria?cofre=${v.id}`, label: t.activity.openIn }}>
	{#if data.activity === null}
		<p>{t.activity.unavailable}</p>
	{:else}
		<AuditFeed rows={data.activity.rows} names={data.activity.names} empty={t.activity.empty} />
	{/if}
</Panel>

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
