<script lang="ts">
	import Avatar from '#lib/components/Avatar.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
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
	const roleTone = (r: OrgRole) => (r === 'owner' || r === 'admin' ? 'admin' : r === 'guest' ? 'locked' : 'neutral');
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle}>
	{#snippet actions()}
		{#if data.org}
			<button class="btn" type="button" onclick={() => (editing = true)}><Icon name="check" size={16} /> {t.edit.open}</button>
			<button class="btn danger" type="button" onclick={() => (deleting = true)}><Icon name="trash" size={16} /> {t.remove.open}</button>
		{:else}
			<button class="btn primary" type="button" onclick={() => (creating = true)}><Icon name="plus" size={16} /> {t.create.open}</button>
		{/if}
	{/snippet}
</PageHeader>

{#if !data.person}
	<div class="banner warn" role="note"><Icon name="info" /><p>{t.tokenNotice}</p></div>
{/if}

{#if !data.org}
	<div class="table-card">
		<EmptyState icon="server" title={t.none.title} description={t.none.desc}>
			<button class="btn small primary" type="button" onclick={() => (creating = true)}>{t.create.open}</button>
		</EmptyState>
	</div>
{:else}
	<div class="facts-grid">
		<div class="fact"><span class="k">{t.facts.name}</span><span class="v">{data.org.name}</span></div>
		<div class="fact"><span class="k">{t.facts.slug}</span><span class="v mono">{data.org.slug}</span></div>
		<div class="fact"><span class="k">{t.facts.defaultRole}</span><span class="v">{t.roles[data.org.defaultRole]}</span></div>
		<div class="fact"><span class="k">{t.facts.retention}</span><span class="v">{f.plural(t.days, data.org.auditRetentionDays)}</span></div>
		<div class="fact"><span class="k">{t.facts.created}</span><span class="v">{f.formatDate(data.org.createdAt)}</span></div>
	</div>

	<section class="block">
		<div class="card-head"><h2>{t.members.title}</h2><p class="muted">{t.members.desc}</p></div>
		<div class="toolbar">
			<form method="GET" class="grow" role="search">
				<label class="sr-only" for="busca">{t.members.search}</label>
				<input id="busca" name="busca" type="search" placeholder={t.members.search} value={data.q} maxlength="64"
					autocomplete="off" spellcheck="false" />
			</form>
		</div>
		<div class="table-card">
			{#if data.members.length === 0}
				<EmptyState icon="users" title={t.members.empty} />
			{:else}
				<div class="table-scroll">
					<table class="table">
						<thead>
							<tr>
								<th scope="col">{t.members.user}</th>
								<th scope="col">{t.members.role}</th>
								<th scope="col"><span class="sr-only">{t.members.actions}</span></th>
							</tr>
						</thead>
						<tbody>
							{#each data.members as m (m.userId)}
								<tr data-copy={m.userId}>
									<td class="primary">
										<a class="row-link" href="/usuarios/{m.userId}">
											<Avatar name={m.displayName || m.username} />
											<span>{m.username}{#if m.displayName}<span class="sub">{m.displayName}</span>{/if}</span>
										</a>
									</td>
									<td data-label={t.members.role}><StatePill state={roleTone(m.role)} label={t.roles[m.role]} /></td>
									<td class="actions">
										<button class="btn small" type="button" data-key="r" data-opens-confirm onclick={() => pickRole(m)}>{t.role.open}</button>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</div>
		<Pager next={data.next} label={t.members.pager} />
	</section>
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
