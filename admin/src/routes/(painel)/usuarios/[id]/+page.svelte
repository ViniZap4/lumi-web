<script lang="ts">
	import { enhance } from '$app/forms';
	import AuditFeed from '#lib/components/AuditFeed.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import Disc from '#lib/components/Disc.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Named from '#lib/components/Named.svelte';
	import MoreMenu, { type MoreItem } from '#lib/components/MoreMenu.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import PasswordChoice from '#lib/components/PasswordChoice.svelte';
	import SecretDialog from '#lib/components/SecretDialog.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
	import UserBooks from '#lib/components/UserBooks.svelte';
	import { withToast } from '#lib/enhance.ts';
	import { shortId } from '#lib/format.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import { mayGive } from '#lib/members.ts';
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
	const about = $derived(
		[
			user.lastSeenAt ? fmt(t.about.seen, { when: f.formatRelative(user.lastSeenAt) }) : t.about.never,
			...(user.lastLoginAt ? [fmt(t.about.login, { when: f.formatRelative(user.lastLoginAt) })] : []),
			f.plural(t.about.sessions, user.sessions),
			fmt(t.about.since, { date: f.formatDate(user.createdAt) }),
			...(user.failedLogins > 0 ? [f.plural(t.about.failures, user.failedLogins)] : []),
			...(user.serverAdmin ? [t.about.admin] : [])
		].join(' ')
	);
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
	back={{ href: '/usuarios', label: i.t.users.title }}
	subtitle={about}>
	{#snippet lead()}
		{#if lockedNow}<Disc big icon="lock" tone="warn" />{:else}<Disc big name={user.displayName || user.username} off={user.state === 'disabled'} />{/if}
	{/snippet}
	{#snippet actions()}
		{#if canGive}
			<button class="btn" type="button" data-key="a" data-opens-confirm onclick={() => (giveOpen = true)}>{i.t.members.giveAccess} <kbd aria-hidden="true">a</kbd></button>
		{/if}
		<MoreMenu label={user.displayName || user.username} items={more} />
	{/snippet}
</PageHeader>

{#if user.state === 'disabled'}
	<div class="banner alert"><Icon name="ban" /><p>{fmt(t.disabledBanner, { since: user.disabledAt ? fmt(t.disabledSince, { date: f.formatDateTime(user.disabledAt) }) : '' })}</p>
		<form method="POST" action="?/enable" use:enhance={track('enable')}>
			<button class="btn small" type="submit" data-key="e" data-confirm="tap" disabled={busy === 'enable'}>{t.enable} <kbd aria-hidden="true">e</kbd></button>
		</form>
	</div>
{:else if lockedNow}
	<div class="banner warn"><Icon name="lock" /><p>{fmt(t.lockedBanner, { until: f.formatDateTime(user.lockedUntil), failures: f.plural(t.wrongPasswords, user.failedLogins) })}</p>
		<form method="POST" action="?/unlock" use:enhance={track('unlock')}>
			<button class="btn small" type="submit" data-key="u" data-confirm="tap" disabled={busy === 'unlock'}>{t.unlock} <kbd aria-hidden="true">u</kbd></button>
		</form>
	</div>
{/if}

{#if data.books === 'failed'}
	<div class="banner warn" role="alert"><Icon name="alert" /><p>{i.t.members.person.error}</p></div>
{:else if data.books}
	<UserBooks {user} books={data.books} q={data.q} self={data.self} bind:addOpen={giveOpen} />
{/if}

{#if data.groups}
	<section class="block" aria-labelledby="user-groups">
		<h2 id="user-groups">{t.groups.title}</h2>
		{#if data.groups.length === 0}
			<p class="muted">{t.groups.empty}</p>
		{:else}
			<table class="table">
				<tbody>
					{#each data.groups as g (g.id)}
						<tr data-copy={g.id}><td class="primary"><a class="row-link" href="/grupos/{g.id}">{g.name}</a></td><td class="muted end">{i.t.groups.roles[g.myRole]}</td></tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</section>
{/if}

<div class="grid-2">
	<div>
		<section class="block" aria-labelledby="user-sessions">
			<div class="card-head">
				<h2 id="user-sessions">{t.sessions.title}</h2>
				{#if data.sessions.length > 0}<a href="/sessoes?usuario={user.id}">{t.sessions.openIn}</a>{/if}
			</div>
			<div class="table-card">
				{#if data.sessions.length === 0}
					<EmptyState title={t.sessions.emptyTitle} description={t.sessions.emptyDesc} />
				{:else}
					<table class="table">
						<thead>
							<tr><th scope="col">{t.sessions.client}</th><th scope="col">{t.sessions.lastUsed}</th><th scope="col">{t.sessions.expires}</th><th scope="col"><span class="sr-only">{t.sessions.actions}</span></th></tr>
						</thead>
						<tbody>
							{#each data.sessions as s (s.id)}
								<tr>
									<td class="primary" title={s.id}>{i.t.sessions.clients[s.client]} <span class="sub">{fmt(t.sessions.since, { date: f.formatDate(s.createdAt) })}</span></td>
									<td data-label={t.sessions.lastUsed} title={f.formatDateTime(s.lastUsedAt)}>{f.formatRelative(s.lastUsedAt)}</td>
									<td data-label={t.sessions.expires}>{f.formatDate(s.expiresAt)}</td>
									<td class="actions">
										<button class="btn small danger" type="button" data-key="d" data-opens-confirm 
											onclick={() => { revoking = { id: s.id, label: shortId(s.id) }; revokeOpen = true; }}>{t.sessions.end}</button>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				{/if}
			</div>
			{#if data.sessionsMore}<p class="hint">{t.sessions.more}</p>{/if}
		</section>

		{#if data.books === null}
		<section class="block" aria-labelledby="user-vaults">
			<h2 id="user-vaults">{t.vaults.title}</h2>
			<div class="table-card">
				{#if data.vaults.length === 0}
					<EmptyState title={t.vaults.emptyTitle} description={t.vaults.emptyDesc} />
				{:else}
					<table class="table">
						<thead>
							<tr><th scope="col">{t.vaults.vault}</th><th scope="col">{t.vaults.role}</th><th scope="col" class="num">{t.vaults.notes}</th><th scope="col" class="num">{t.vaults.crdt}</th></tr>
						</thead>
						<tbody>
							{#each data.vaults as v (v.id)}
								<tr>
									<td class="primary"><a class="row-link" href="/cofres/{v.id}"><Named name={v.name} id={v.slug} /></a></td>
									<td data-label={t.vaults.role}>{#if v.owner.id === user.id}<StatePill state="owner" label={t.vaults.owner} />{:else}{t.vaults.member}{/if}</td>
									<td data-label={t.vaults.notes} class="num">{f.formatInt(v.notes)}</td>
									<td data-label={t.vaults.crdt} class="num">{f.formatBytes(v.crdtBytes)}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				{/if}
			</div>
		</section>
		{/if}
	</div>

	<section class="card">
		<div class="card-head">
			<h2>{t.activity.title}</h2>
			<a href="/auditoria?usuario={user.id}">{t.activity.openIn}</a>
		</div>
		{#if data.activity === null}
			<p class="muted">{t.activity.unavailable}</p>
		{:else}
			<AuditFeed rows={data.activity.rows} names={data.activity.names} empty={t.activity.empty} />
		{/if}
	</section>
</div>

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
	.end {
		text-align: right;
	}
	.banner form {
		margin-left: auto;
	}
	.vaults {
		margin: 0.5rem 0;
		padding-left: 1.2rem;
		color: var(--ink-1);
	}
</style>
