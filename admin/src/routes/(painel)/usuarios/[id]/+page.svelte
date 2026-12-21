<script lang="ts">
	import { enhance } from '$app/forms';
	import AuditFeed from '#lib/components/AuditFeed.svelte';
	import Avatar from '#lib/components/Avatar.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PasswordChoice from '#lib/components/PasswordChoice.svelte';
	import SecretDialog from '#lib/components/SecretDialog.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
	import UserBooks from '#lib/components/UserBooks.svelte';
	import { withToast } from '#lib/enhance.ts';
	import { shortId } from '#lib/format.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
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

	function track(name: string) {
		return withToast({ pending: (on) => (busy = on ? name : null) });
	}
</script>

<svelte:head>
	<title>{fmt(t.pageTitle, { name: user.username })} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<nav class="crumbs" aria-label={t.crumbs}>
	<a href="/usuarios">{i.t.users.title}</a> <Icon name="chevron" size={14} /> <span aria-current="page">{user.username}</span>
</nav>

<header class="profile">
	<Avatar name={user.displayName || user.username} size={56} />
	<div class="who">
		<h1>{user.username}</h1>
		<p class="row">
			<StatePill state={user.state} />
			{#if user.serverAdmin}<StatePill state="admin" label={i.t.users.serverAdmin} />{/if}
			{#if user.displayName}<span>{user.displayName}</span>{/if}
			<span class="muted">{fmt(t.createdOn, { date: f.formatDate(user.createdAt) })}</span>
			<span class="muted mono" title={user.id}>{shortId(user.id)}</span>
		</p>
	</div>
	<div class="row actions">
		<button class="btn" type="button" data-key="r" data-opens-confirm onclick={() => (passwordOpen = true)}><Icon name="key" size={16} /> {t.resetPassword}</button>
		{#if user.state === 'locked' || user.failedLogins > 0}
			<form method="POST" action="?/unlock" use:enhance={track('unlock')}>
				<button class="btn" type="submit" data-key="u" data-confirm disabled={busy === 'unlock'}><Icon name="unlock" size={16} /> {t.unlock}</button>
			</form>
		{/if}
		<button class="btn" type="button" onclick={() => (adminOpen = true)} aria-pressed={user.serverAdmin}>
			<Icon name="shield" size={16} /> {user.serverAdmin ? t.removeAdmin : t.makeAdmin}
		</button>
		{#if user.sessions > 0}
			<button class="btn" type="button" onclick={() => (logoutOpen = true)}><Icon name="logout" size={16} /> {t.endSessions}</button>
		{/if}
		<button class="btn" type="button" onclick={() => (mfaOpen = true)}><Icon name="shield" size={16} /> {t.mfa.open}</button>
		{#if user.state === 'disabled'}
			<form method="POST" action="?/enable" use:enhance={track('enable')}>
				<button class="btn" type="submit" data-key="e" data-confirm disabled={busy === 'enable'}><Icon name="check" size={16} /> {t.enable}</button>
			</form>
		{:else}
			<button class="btn danger" type="button" data-key="d" data-opens-confirm onclick={() => (disableOpen = true)}><Icon name="ban" size={16} /> {t.disable}</button>
		{/if}
		<button class="btn danger solid" type="button" onclick={() => (deleteOpen = true)}><Icon name="trash" size={16} /> {t.delete.confirm}</button>
	</div>
</header>

{#if user.state === 'disabled'}
	<div class="banner alert"><Icon name="ban" /><p>{fmt(t.disabledBanner, { since: user.disabledAt ? fmt(t.disabledSince, { date: f.formatDateTime(user.disabledAt) }) : '' })}</p></div>
{:else if lockedNow}
	<div class="banner warn"><Icon name="lock" /><p>{fmt(t.lockedBanner, { until: f.formatDateTime(user.lockedUntil), failures: f.plural(t.wrongPasswords, user.failedLogins) })}</p></div>
{/if}

<div class="facts-grid">
	<div class="fact"><span class="k">{t.facts.lastSeen}</span><span class="v" title={f.formatDateTime(user.lastSeenAt)}>{f.formatRelative(user.lastSeenAt)}</span></div>
	<div class="fact"><span class="k">{t.facts.lastLogin}</span><span class="v" title={f.formatDateTime(user.lastLoginAt)}>{f.formatRelative(user.lastLoginAt)}</span></div>
	<div class="fact"><span class="k">{t.facts.sessions}</span><span class="v">{f.formatInt(user.sessions)}</span></div>
	<div class="fact"><span class="k">{t.facts.vaults}</span><span class="v">{f.formatInt(user.vaults)} <small>{fmt(t.facts.ownerOf, { n: f.formatInt(user.ownedVaults) })}</small></span></div>
	<div class="fact" class:warn={user.failedLogins > 0}><span class="k">{t.facts.failures}</span><span class="v">{f.formatInt(user.failedLogins)}</span></div>
	<div class="fact"><span class="k">{t.facts.serverAdmin}</span><span class="v">{user.serverAdmin ? t.facts.yes : t.facts.no}</span></div>
</div>

{#if data.groups}
	<section class="block">
		<div class="card-head">
			<h2>{t.groups.title}</h2>
			<a href="/acesso?usuario={user.id}">{t.groups.access}</a>
		</div>
		{#if data.groups.length === 0}
			<p class="muted">{t.groups.empty}</p>
		{:else}
			<ul class="chips">
				{#each data.groups as g (g.id)}
					<li><a href="/grupos/{g.id}">{g.name}</a> <span class="muted">{i.t.groups.roles[g.myRole]}</span></li>
				{/each}
			</ul>
		{/if}
	</section>
{/if}

{#if data.books === 'failed'}
	<p class="banner warn" role="alert">{i.t.members.person.error}</p>
{:else if data.books}
	<UserBooks {user} books={data.books} q={data.q} self={data.self} />
{/if}

<div class="grid-2">
	<div>
		<section class="block">
			<div class="card-head">
				<h2>{t.sessions.title}</h2>
				{#if data.sessions.length > 0}<a href="/sessoes?usuario={user.id}">{t.sessions.openIn}</a>{/if}
			</div>
			<div class="table-card">
				{#if data.sessions.length === 0}
					<EmptyState icon="activity" title={t.sessions.emptyTitle} description={t.sessions.emptyDesc} />
				{:else}
					<table class="table">
						<thead>
							<tr><th scope="col">{t.sessions.session}</th><th scope="col">{t.sessions.client}</th><th scope="col">{t.sessions.lastUsed}</th><th scope="col">{t.sessions.expires}</th><th scope="col"><span class="sr-only">{t.sessions.actions}</span></th></tr>
						</thead>
						<tbody>
							{#each data.sessions as s (s.id)}
								<tr>
									<td class="primary"><span class="mono" title={s.id}>{shortId(s.id)}</span> <span class="muted">{fmt(t.sessions.since, { date: f.formatDate(s.createdAt) })}</span></td>
									<td data-label={t.sessions.client}>{i.t.sessions.clients[s.client]}</td>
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
		<section class="block">
			<h2>{t.vaults.title}</h2>
			<div class="table-card">
				{#if data.vaults.length === 0}
					<EmptyState icon="vault" title={t.vaults.emptyTitle} description={t.vaults.emptyDesc} />
				{:else}
					<table class="table">
						<thead>
							<tr><th scope="col">{t.vaults.vault}</th><th scope="col">{t.vaults.role}</th><th scope="col" class="num">{t.vaults.notes}</th><th scope="col" class="num">{t.vaults.crdt}</th></tr>
						</thead>
						<tbody>
							{#each data.vaults as v (v.id)}
								<tr>
									<td class="primary"><a class="row-link" href="/cofres/{v.id}"><span class="mono">{v.slug}</span>{#if v.name}<span class="sub">{v.name}</span>{/if}</a></td>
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
			<AuditFeed entries={data.activity} empty={t.activity.empty} />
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
		<div class="banner alert">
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
	.profile {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 1rem 1.25rem;
		margin: 0.5rem 0 1.25rem;
	}
	.who {
		flex: 1 1 16rem;
		min-width: 0;
	}
	.who h1 {
		margin: 0 0 0.3rem;
		font-family: var(--font-mono);
	}
	.who p {
		margin: 0;
	}
	.actions {
		justify-content: flex-end;
	}
	.facts-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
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
	.fact .v small {
		font-weight: 400;
		color: var(--color-text-dim);
	}
	.fact.warn .v {
		color: var(--color-warning);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.chips li {
		padding: 0.2rem 0.6rem;
		border: 1px solid var(--color-border);
		border-radius: 999px;
		background: var(--color-surface);
	}
	.vaults {
		margin: 0.5rem 0;
		padding-left: 1.2rem;
		color: var(--color-text);
	}
</style>
