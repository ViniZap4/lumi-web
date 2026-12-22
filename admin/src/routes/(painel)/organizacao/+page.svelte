<script lang="ts">
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import Disc from '#lib/components/Disc.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Facts from '#lib/components/Facts.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Named from '#lib/components/Named.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import RoleButton from '#lib/components/RoleButton.svelte';
	import Row from '#lib/components/Row.svelte';
	import Rows from '#lib/components/Rows.svelte';
	import { ORG_ROLES, type OrgMember, type OrgRole } from '#lib/enterprise.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.org);
	const f = $derived(i.f);

	let creating = $state(false);
	let editing = $state(false);
	let deleting = $state(false);
	let target = $state<OrgMember | null>(null);
	let roleOpen = $state(false);
	let nextRole = $state<OrgRole>('member');

	function pickRole(m: OrgMember) {
		target = m;
		nextRole = m.role;
		roleOpen = true;
	}
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader title={t.title} subtitle={t.subtitle}>
	{#snippet actions()}
		{#if data.org}
			<button class="btn" type="button" onclick={() => (editing = true)}>{t.edit.open}</button>
			<button class="btn danger" type="button" onclick={() => (deleting = true)}>{t.remove.open}</button>
		{:else}
			<button class="btn primary" type="button" data-key="a" data-opens-confirm onclick={() => (creating = true)}>{t.create.open}</button>
		{/if}
	{/snippet}
</PageHeader>

{#if !data.person}
	<div class="banner warn" role="note"><Icon name="info" /><p>{t.tokenNotice}</p></div>
{/if}

{#if !data.org}
	<EmptyState title={t.none.title} description={t.none.desc} />
{:else}
	<Panel id="org-about" title={t.about}>
		<Facts items={[
			{ label: t.facts.name, value: data.org.name },
			{ label: t.facts.slug, value: data.org.slug },
			{ label: t.facts.defaultRole, value: t.roles[data.org.defaultRole] },
			{ label: t.facts.retention, value: f.plural(t.days, data.org.auditRetentionDays) },
			{ label: t.facts.created, value: f.formatDate(data.org.createdAt) }
		]} />
	</Panel>

	<Panel id="org-members" title={t.members.title} count={data.members.length ? `${data.members.length}${data.next ? '+' : ''}` : undefined}>
		<p>{t.members.desc}</p>
		<form method="GET" class="find" role="search">
			<label class="sr-only" for="busca">{t.members.search}</label>
			<input id="busca" name="busca" type="search" placeholder={t.members.search} value={data.q} maxlength="64" autocomplete="off" spellcheck="false" />
		</form>
		{#if data.members.length === 0}
			<p>{t.members.empty}</p>
		{:else}
			<Rows cols={[t.members.user, t.members.role, '', t.members.actions]} end="actions">
				{#each data.members as m (m.userId)}
					<Row label={m.displayName || m.username} opens data-copy={m.userId} actions={[{ label: t.role.open, inValue: true, run: () => pickRole(m) }]}>
						{#snippet icon()}<Disc name={m.displayName || m.username} />{/snippet}
						<a class="row-link" href="/usuarios/{m.userId}"><Named name={m.displayName} id={m.username} person /></a>
						{#snippet value()}<RoleButton role={t.roles[m.role]} onclick={() => pickRole(m)} />{/snippet}
					</Row>
				{/each}
			</Rows>
		{/if}
		<Pager next={data.next} label={t.members.pager} />
	</Panel>
{/if}

<ConfirmDialog bind:open={creating} title={t.create.title} action="?/create" confirmLabel={t.create.confirm}>
	<p>{t.create.body}</p>
	<div class="field">
		<label for="org-name">{t.create.name}</label>
		<input id="org-name" name="name" type="text" required maxlength="120" autocomplete="off" />
	</div>
	<div class="field">
		<label for="org-slug">{t.create.slug}</label>
		<input id="org-slug" name="slug" type="text" required maxlength="63" pattern="[a-z0-9][a-z0-9\-]*" autocomplete="off"
			autocapitalize="off" spellcheck="false" aria-describedby="org-slug-hint" />
		<span class="hint" id="org-slug-hint">{t.create.slugHint}</span>
	</div>
	<div class="field">
		<label for="org-owners">{t.create.owners}</label>
		<input id="org-owners" name="owners" type="text" required autocomplete="off" autocapitalize="off" spellcheck="false"
			aria-describedby="org-owners-hint" />
		<span class="hint" id="org-owners-hint">{t.create.ownersHint}</span>
	</div>
	<div class="field">
		<label for="org-role">{t.create.defaultRole}</label>
		<select id="org-role" name="default_role">
			<option value="member" selected>{t.roles.member}</option>
			<option value="guest">{t.roles.guest}</option>
		</select>
	</div>
	<div class="field">
		<label for="org-retention">{t.create.retention}</label>
		<input id="org-retention" name="retention" type="number" required min={data.retention.min} max={data.retention.max}
			value={data.retention.default} aria-describedby="org-retention-hint" />
		<span class="hint" id="org-retention-hint">{fmt(t.create.retentionHint, { min: data.retention.min, max: data.retention.max })}</span>
	</div>
</ConfirmDialog>

{#if data.org}
	<ConfirmDialog bind:open={editing} title={t.edit.title} action="?/update" confirmLabel={t.edit.confirm}>
		<div class="field">
			<label for="org-ename">{t.create.name}</label>
			<input id="org-ename" name="name" type="text" required maxlength="120" value={data.org.name} autocomplete="off" />
		</div>
		<div class="field">
			<label for="org-erole">{t.create.defaultRole}</label>
			<select id="org-erole" name="default_role" value={data.org.defaultRole}>
				<option value="member">{t.roles.member}</option>
				<option value="guest">{t.roles.guest}</option>
			</select>
		</div>
	</ConfirmDialog>

	<ConfirmDialog bind:open={deleting} title={fmt(t.remove.title, { name: data.org.name })} action="?/delete"
		confirmLabel={t.remove.confirm} danger requireText={data.org.slug}>
		<p>{t.remove.body}</p>
	</ConfirmDialog>
{/if}

{#if target}
	<ConfirmDialog bind:open={roleOpen} title={fmt(t.role.title, { name: target.username })} action="?/role"
		fields={{ user: target.userId, username: target.username }} confirmLabel={t.role.confirm} ready={nextRole !== target.role}>
		<div class="field">
			<label for="org-mrole">{t.members.role}</label>
			<select id="org-mrole" name="role" bind:value={nextRole}>
				{#each ORG_ROLES as r (r)}<option value={r}>{t.roles[r]}</option>{/each}
			</select>
		</div>
		<p class="hint">{t.role.hint}</p>
	</ConfirmDialog>
{/if}
