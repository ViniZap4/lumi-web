<script lang="ts">
	import { enhance } from '$app/forms';
	import AuditFeed from '#lib/components/AuditFeed.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import Disc from '#lib/components/Disc.svelte';
	import Facts from '#lib/components/Facts.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Named from '#lib/components/Named.svelte';
	import MoreMenu, { type MoreItem } from '#lib/components/MoreMenu.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import PasswordChoice from '#lib/components/PasswordChoice.svelte';
	import Row from '#lib/components/Row.svelte';
	import Rows from '#lib/components/Rows.svelte';
	import SecretDialog from '#lib/components/SecretDialog.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
	import UserBooks from '#lib/components/UserBooks.svelte';
	import { withToast } from '#lib/enhance.ts';
	import { shortId } from '#lib/format.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import { mayGive } from '#lib/members.ts';
	import { withQuery } from '#lib/panes.ts';
	import { passwordReady } from '#lib/rules.ts';
	import { toast } from '#lib/toast.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.users.detail);
	const f = $derived(i.f);
	const user = $derived(data.user);

	type VaultRef = { id: string; slug: string; name: string };

	let passwordOpen = $state(false);
	let disableOpen = $state(false);
	let deleteOpen = $state(false);
	let logoutOpen = $state(false);
	let mfaOpen = $state(false);
	let adminOpen = $state(false);
	let unlockOpen = $state(false);
	let revoking = $state<{ id: string; label: string } | null>(null);
	let revokeOpen = $state(false);
	let busy = $state<string | null>(null);
	let mode = $state<'gerar' | 'definir'>('gerar');
	let password = $state('');
	let repeat = $state('');
	let generated = $state<string | null>(null);
	let generatedOpen = $state(false);
	/** Set by a 409 sole_admin_vaults answer, or up front from the vaults the user owns. */
	let soleVaults = $state<VaultRef[] | null>(null);
	let ackVaults = $state(false);

	const owned = $derived<VaultRef[]>(
		data.vaults.filter((v) => v.owner.id === user.id).map((v) => ({ id: v.id, slug: v.slug, name: v.name }))
	);
	const vaultsToDelete = $derived(soleVaults ?? (user.ownedVaults > 0 ? owned : []));
	const lockedNow = $derived(user.state === 'locked');
	/** Only the time while it is still today. */
	const until = $derived.by(() => {
		const at = user.lockedUntil;
		return at && f.formatDate(at) === f.formatDate(new Date().toISOString()) ? f.formatShortClock(new Date(at)) : f.formatDateTime(at);
	});

	$effect(() => {
		if (!passwordOpen) {
			password = '';
			repeat = '';
			mode = 'gerar';
		}
	});
	$effect(() => {
		if (!deleteOpen) {
			ackVaults = false;
			soleVaults = null;
		}
	});

	let giveOpen = $state(false);
	/** One's own role is never one's own to give; a disabled account takes no more access. */
	const canGive = $derived(data.books !== null && data.books !== 'failed' && mayGive(data.self, user));
	const about = $derived(user.lastSeenAt ? fmt(t.about.seen, { when: f.formatRelative(user.lastSeenAt) }) : t.about.never);
	const account = $derived([
		{ label: t.account.login, value: f.formatRelative(user.lastLoginAt) },
		...(user.failedLogins > 0 ? [{ label: t.account.failures, value: f.formatInt(user.failedLogins) }] : []),
		{ label: t.account.admin, value: user.serverAdmin ? t.account.yes : t.account.no },
		{ label: t.account.since, value: f.formatDate(user.createdAt) }
	]);
	const more = $derived.by((): MoreItem[] => [
		{ label: t.resetPassword, key: 'r', run: () => (passwordOpen = true) },
		...(user.failedLogins > 0 && !lockedNow ? [{ label: t.unlock, key: 'u', run: () => (unlockOpen = true) }] : []),
		...(user.sessions > 0 ? [{ label: t.endSessions, hint: f.plural(t.about.open, user.sessions), run: () => (logoutOpen = true) }] : []),
		{ label: t.mfa.open, run: () => (mfaOpen = true) },
		{ label: user.serverAdmin ? t.removeAdmin : t.makeAdmin, run: () => (adminOpen = true) },
		...(user.state === 'disabled' ? [] : [{ label: t.disable, key: 'd', danger: true, run: () => (disableOpen = true) }]),
		{ label: t.delete.confirm, danger: true, run: () => (deleteOpen = true) }
	]);

	function track(name: string) {
		return withToast({ pending: (on) => (busy = on ? name : null) });
	}
</script>

<svelte:head>
	<title>{fmt(t.pageTitle, { name: user.username })} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader title={user.displayName || user.username} id={user.displayName ? `@${user.username}` : undefined}
	back={{ href: withQuery('/usuarios', data.people.query), label: i.t.users.title }}
	subtitle={about}>
	{#snippet lead()}
		{#if lockedNow}<Disc big icon="lock" tone="warn" />{:else}<Disc big name={user.displayName || user.username} off={user.state === 'disabled'} />{/if}
	{/snippet}
	{#snippet actions()}
		{#if user.state === 'disabled'}
			<form method="POST" action="?/enable" use:enhance={track('enable')}>
				<button class="btn primary" type="submit" data-key="e" data-confirm="tap" disabled={busy === 'enable'}>{t.enable}</button>
			</form>
		{:else if lockedNow}
			<form method="POST" action="?/unlock" use:enhance={track('unlock')}>
				<button class="btn primary" type="submit" data-key="u" data-confirm="tap" disabled={busy === 'unlock'}>{t.unlock}</button>
			</form>
		{/if}
		{#if canGive}
			<button class="btn" type="button" data-key="a" data-opens-confirm onclick={() => (giveOpen = true)}>{i.t.members.giveAccess}</button>
		{/if}
		<MoreMenu label={user.displayName || user.username} items={more} />
	{/snippet}
</PageHeader>

{#if user.state === 'disabled'}
	<div class="banner alert"><Icon name="ban" /><p>{fmt(t.disabledBanner, { since: user.disabledAt ? fmt(t.disabledSince, { date: f.formatDateTime(user.disabledAt) }) : '' })}</p></div>
{:else if lockedNow}
	<div class="banner warn"><Icon name="lock" /><div><p><strong>{fmt(t.lockedBanner, { until, failures: f.plural(t.wrongPasswords, user.failedLogins) })}</strong></p><p>{t.lockedAdvice}</p></div></div>
{/if}

{#if data.books === 'failed'}
	<div class="banner warn" role="alert"><Icon name="alert" /><p>{i.t.members.person.error}</p></div>
{:else if data.books}
	<UserBooks {user} books={data.books} q={data.q} self={data.self} bind:addOpen={giveOpen} list={data.people.query} />
{:else}
	<Panel id="user-vaults" title={t.vaults.title} count={`${data.vaults.length}${data.vaultsMore ? '+' : ''}`}>
		{#if data.vaults.length === 0}
			<p>{t.vaults.emptyDesc}</p>
		{:else}
			<Rows cols={[t.vaults.vault, t.vaults.role, t.vaults.notes]} end="arrow">
				{#each data.vaults as v (v.id)}
					<Row opens data-copy={v.id}>
						{#snippet icon()}<span class="glyph"><Icon name="book" /></span>{/snippet}
						<a class="row-link" href="/cofres/{v.id}"><Named name={v.name} id={v.slug} /></a>
						{#snippet value()}{#if v.owner.id === user.id}<StatePill state="owner" label={t.vaults.owner} />{:else}{t.vaults.member}{/if}{/snippet}
						{#snippet why()}{f.plural(t.vaults.count, v.notes)}{/snippet}
					</Row>
				{/each}
			</Rows>
		{/if}
	</Panel>
{/if}

{#if data.groups}
	<Panel id="user-groups" title={t.groups.title} count={data.groups.length || undefined}>
		{#if data.groups.length === 0}
			<p>{t.groups.empty}</p>
		{:else}
			<Rows cols={[t.groups.group, t.groups.role]} end="arrow">
				{#each data.groups as g (g.id)}
					<Row opens data-copy={g.id}>
						{#snippet icon()}<span class="glyph"><Icon name="users" /></span>{/snippet}
						<a class="row-link" href="/grupos/{g.id}">{g.name}</a>
						{#snippet value()}{i.t.groups.roles[g.myRole]}{/snippet}
					</Row>
				{/each}
			</Rows>
		{/if}
	</Panel>
{/if}

<Panel id="user-sessions" title={t.sessions.title} count={data.sessions.length || undefined} link={data.sessions.length ? { href: `/sessoes?usuario=${user.id}`, label: t.sessions.openIn } : undefined}>
	{#if data.sessions.length === 0}
		<p>{t.sessions.emptyDesc}</p>
	{:else}
		<Rows cols={[t.sessions.client, t.sessions.lastUsed, t.sessions.expires, t.sessions.actions]} end="actions">
			{#each data.sessions as s (s.id)}
				<Row label={i.t.sessions.clients[s.client]} actions={[{ label: t.sessions.end, key: 'd', danger: true, run: () => { revoking = { id: s.id, label: shortId(s.id) }; revokeOpen = true; } }]}>
					{#snippet icon()}<span class="glyph"><Icon name="device" /></span>{/snippet}
					<span title={s.id}>{i.t.sessions.clients[s.client]}</span>
					{#snippet value()}<span title={f.formatDateTime(s.lastUsedAt)}>{f.formatRelative(s.lastUsedAt)}</span>{/snippet}
					{#snippet why()}<span title={fmt(t.sessions.since, { date: f.formatDate(s.createdAt) })}>{fmt(t.sessions.until, { date: f.formatDate(s.expiresAt) })}</span>{/snippet}
				</Row>
			{/each}
		</Rows>
		{#if data.sessionsMore}<p>{t.sessions.more}</p>{/if}
	{/if}
</Panel>

<Panel id="user-account" title={t.account.title}>
	<Facts items={account} />
</Panel>

<Panel id="user-activity" title={t.activity.title} link={{ href: `/auditoria?usuario=${user.id}`, label: t.activity.openIn }}>
	{#if data.activity === null}
		<p>{t.activity.unavailable}</p>
	{:else}
		<AuditFeed rows={data.activity.rows} names={data.activity.names} empty={t.activity.empty} />
	{/if}
</Panel>

<ConfirmDialog bind:open={passwordOpen} title={fmt(t.password.title, { name: user.username })} action="?/password"
	confirmLabel={t.password.confirm} ready={passwordReady(mode, password, repeat)} quiet
	onsuccess={(d) => {
		if (typeof d?.generated === 'string') {
			generated = d.generated;
			generatedOpen = true;
		} else if (typeof d?.message === 'string') {
			toast(d.message, 'ok');
		}
	}}>
	<p>{t.password.body}</p>
	<PasswordChoice bind:mode bind:password bind:repeat />
</ConfirmDialog>

<SecretDialog bind:open={generatedOpen} title={fmt(t.password.doneTitle, { name: user.username })} secret={generated}>
	<p>{t.password.doneBody}</p>
</SecretDialog>

<ConfirmDialog bind:open={mfaOpen} title={fmt(t.mfa.title, { name: user.username })} action="?/mfaReset" confirmLabel={t.mfa.confirm}
	danger requireText={user.username} requireLabel={t.mfa.typeLabel}>
	<p>{t.mfa.body}</p>
</ConfirmDialog>

<ConfirmDialog bind:open={logoutOpen} title={fmt(t.logout.title, { name: user.username })} action="?/logoutAll" confirmLabel={t.logout.confirm} danger>
	<p>{fmt(t.logout.body, { sessions: f.plural(t.logout.sessions, user.sessions) })}</p>
</ConfirmDialog>

<ConfirmDialog bind:open={adminOpen}
	title={fmt(user.serverAdmin ? t.admin.removeTitle : t.admin.makeTitle, { name: user.username })}
	action="?/serverAdmin" fields={{ enabled: user.serverAdmin ? 'false' : 'true' }}
	confirmLabel={user.serverAdmin ? t.admin.removeConfirm : t.admin.makeConfirm} danger={!user.serverAdmin}>
	{#if user.serverAdmin}
		<p>{t.admin.removeBody}</p>
	{:else}
		<p>{t.admin.makeBody}</p>
	{/if}
</ConfirmDialog>

<ConfirmDialog bind:open={unlockOpen} title={fmt(t.unlockDialog.title, { name: user.username })} action="?/unlock" confirmLabel={t.unlock}>
	<p>{f.plural(t.unlockDialog.body, user.failedLogins)}</p>
</ConfirmDialog>

<ConfirmDialog bind:open={disableOpen} title={fmt(t.disableDialog.title, { name: user.username })} action="?/disable" confirmLabel={t.disableDialog.confirm} danger>
	<p>{t.disableDialog.body}</p>
</ConfirmDialog>

{#if revoking}
	<ConfirmDialog bind:open={revokeOpen} title={fmt(t.revoke.title, { label: revoking.label })} action="?/revokeSession"
		fields={{ session: revoking.id }} confirmLabel={t.revoke.confirm} danger>
		<p>{t.revoke.body}</p>
	</ConfirmDialog>
{/if}

<ConfirmDialog bind:open={deleteOpen} title={fmt(t.delete.title, { name: user.username })} action="?/delete" confirmLabel={t.delete.confirm}
	danger requireText={user.username} requireLabel={t.delete.typeLabel}
	fields={vaultsToDelete.length > 0 && ackVaults ? { delete_owned_vaults: 'true' } : {}}
	ready={vaultsToDelete.length === 0 || ackVaults}
	onfailure={(_, d) => {
		if (d && Array.isArray(d.soleAdminVaults)) soleVaults = d.soleAdminVaults as VaultRef[];
	}}>
	<p>{t.delete.body}</p>
	{#if vaultsToDelete.length > 0}
		<div class="banner alert"><Icon name="alert" />
			<div>
				<p><strong>{fmt(t.delete.ownsHead, { name: user.username, vaults: f.plural(t.delete.vaults, vaultsToDelete.length) })}</strong>{t.delete.ownsTail}</p>
				<ul class="vaults">
					{#each vaultsToDelete as v (v.id)}
						<li><span class="mono">{v.slug}</span> {#if v.name}<span class="muted">{v.name}</span>{/if}</li>
					{/each}
				</ul>
				<label class="check">
					<input type="checkbox" bind:checked={ackVaults} />
					<span>{vaultsToDelete.length === 1 ? t.delete.ackOne : t.delete.ackMany}</span>
				</label>
			</div>
		</div>
	{/if}
</ConfirmDialog>

<style>
	.vaults {
		margin: 0.5rem 0;
		padding-left: 1.2rem;
		color: var(--ink-1);
	}
</style>
