<script lang="ts">
	import Avatar from '#lib/components/Avatar.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
	import { GROUP_ROLES, type GroupMember, type GroupRole } from '#lib/enterprise.ts';
	import { shortId } from '#lib/format.ts';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.groups.detail);
	const roles = $derived(i.t.groups.roles);
	const f = $derived(i.f);
	const g = $derived(data.group);

	let editing = $state(false);
	let moving = $state(false);
	let deleting = $state(false);
	let adding = $state(false);
	let target = $state<GroupMember | null>(null);
	let roleOpen = $state(false);
	let removeOpen = $state(false);
	let nextRole = $state<GroupRole>('member');

	function changeRole(m: GroupMember) {
		target = m;
		nextRole = m.role;
		roleOpen = true;
	}
	function remove(m: GroupMember) {
		target = m;
		removeOpen = true;
	}
	const tone = (r: GroupRole) => (r === 'owner' ? 'admin' : r === 'maintainer' ? 'owner' : 'neutral');
</script>

<svelte:head>
	<title>{fmt(t.pageTitle, { name: g.name })} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<nav class="crumbs" aria-label={t.crumbs}>
	<a href="/grupos">{i.t.groups.title}</a>
	{#each data.path as p (p.id)}
		<Icon name="chevron" size={14} /> <a href="/grupos/{p.id}">{p.name}</a>
	{/each}
	<Icon name="chevron" size={14} /> <span aria-current="page">{g.name}</span>
</nav>

<header class="head">
	<div class="who">
		<h1>{g.name}</h1>
		<p class="row">
			<span class="mono">{g.slug}</span>
			<span class="muted">{fmt(t.level, { n: g.depth })}</span>
			<span class="muted mono" title={g.id}>{shortId(g.id)}</span>
		</p>
		{#if g.description}<p class="muted">{g.description}</p>{/if}
	</div>
	<div class="row actions">
		<a class="btn" href="/acesso?grupo={g.id}"><Icon name="lock" size={16} /> {t.access}</a>
		<button class="btn" type="button" onclick={() => (editing = true)}>{t.edit.open}</button>
		<button class="btn" type="button" onclick={() => (moving = true)}>{t.move.open}</button>
		<button class="btn danger" type="button" onclick={() => (deleting = true)}><Icon name="trash" size={16} /> {t.remove.open}</button>
	</div>
</header>

{#if !data.person}
	<div class="banner warn" role="note"><Icon name="info" /><p>{i.t.org.tokenNotice}</p></div>
{/if}

<section class="block">
	<div class="card-head">
		<h2>{t.members.title}</h2>
		<button class="btn small primary" type="button" disabled={!data.person} onclick={() => (adding = true)}>
			<Icon name="plus" size={14} /> {t.members.add}
		</button>
	</div>
	<div class="table-card">
		{#if data.members.length === 0}
			<EmptyState icon="users" title={t.members.empty} description={t.members.emptyDesc} />
		{:else}
			<div class="table-scroll">
				<table class="table">
					<thead>
						<tr>
							<th scope="col">{t.members.user}</th>
							<th scope="col">{t.members.role}</th>
							<th scope="col">{t.members.source}</th>
							<th scope="col">{t.members.added}</th>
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
								<td data-label={t.members.role}><StatePill state={tone(m.role)} label={roles[m.role]} /></td>
								<td data-label={t.members.source}>
									{#if m.idp}<span class="badge" title={t.members.idpTitle}>{fmt(t.members.idp, { provider: m.idp })}</span>{/if}
									{#if m.manual}<span class="muted">{t.members.manual}</span>{/if}
								</td>
								<td data-label={t.members.added} class="muted">{f.formatDate(m.addedAt)}</td>
								<td class="actions">
									<button class="btn small" type="button" data-key="r" data-opens-confirm disabled={!data.person}
										onclick={() => changeRole(m)}>{t.members.changeRole}</button>
									<button class="btn small danger" type="button" data-key="d" data-opens-confirm disabled={!data.person}
										onclick={() => remove(m)}>{t.members.remove}</button>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</div>
</section>

<section class="block">
	<div class="card-head">
		<h2>{t.books.title}</h2>
		<a href="/acesso?grupo={g.id}">{t.access}</a>
	</div>
	<div class="table-card">
		{#if data.books === null}
			<p class="muted pad">{t.books.unavailable}</p>
		{:else if data.books.length === 0}
			<EmptyState icon="vault" title={t.books.empty} description={t.books.emptyDesc} />
		{:else}
			<table class="table">
				<tbody>
					{#each data.books as b (b.id)}
						<tr data-copy={b.id}>
							<td class="primary"><a class="row-link mono" href="/cofres/{b.id}">{b.slug || shortId(b.id)}</a></td>
							<td class="num">{f.plural(t.books.people, b.members)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</div>
</section>

<section class="block">
	<h2>{t.children.title}</h2>
	<div class="table-card">
		{#if data.children.length === 0}
			<EmptyState icon="users" title={t.children.empty} />
		{:else}
			<table class="table">
				<tbody>
					{#each data.children as c (c.id)}
						<tr data-copy={c.id}>
							<td class="primary"><a class="row-link" href="/grupos/{c.id}"><span>{c.name}<span class="sub mono">{c.slug}</span></span></a></td>
							<td class="num">{f.plural(t.children.members, c.members)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</div>
</section>

<ConfirmDialog bind:open={editing} title={t.edit.title} action="?/update" confirmLabel={t.edit.confirm}>
	<div class="field">
		<label for="ge-name">{t.edit.name}</label>
		<input id="ge-name" name="name" type="text" required maxlength="120" value={g.name} autocomplete="off" />
	</div>
	<div class="field">
		<label for="ge-desc">{t.edit.description}</label>
		<textarea id="ge-desc" name="description" maxlength="500" rows="3" value={g.description}></textarea>
	</div>
</ConfirmDialog>

<ConfirmDialog bind:open={moving} title={fmt(t.move.title, { name: g.name })} action="?/reparent" confirmLabel={t.move.confirm}>
	<div class="field">
		<label for="gm-parent">{t.move.parent}</label>
		<select id="gm-parent" name="parent" value={g.parentId ?? ''}>
			<option value="">{t.move.root}</option>
			{#each data.parents as p (p.id)}<option value={p.id}>{p.name} ({p.slug})</option>{/each}
		</select>
	</div>
	<p class="hint">{t.move.hint}</p>
</ConfirmDialog>

<ConfirmDialog bind:open={deleting} title={fmt(t.remove.title, { name: g.name })} action="?/delete" confirmLabel={t.remove.confirm}
	danger requireText={g.slug}>
	<p>{t.remove.body}</p>
</ConfirmDialog>

<ConfirmDialog bind:open={adding} title={fmt(t.member.addTitle, { name: g.name })} action="?/member" confirmLabel={t.member.add}>
	<div class="field">
		<label for="gma-user">{t.member.username}</label>
		<input id="gma-user" name="username" type="text" required maxlength="32" autocomplete="off" autocapitalize="off"
			spellcheck="false" />
	</div>
	<div class="field">
		<label for="gma-role">{t.members.role}</label>
		<select id="gma-role" name="role">
			{#each GROUP_ROLES as r (r)}<option value={r} selected={r === 'member'}>{roles[r]}</option>{/each}
		</select>
	</div>
	<p class="hint">{t.member.hint}</p>
</ConfirmDialog>

{#if target}
	<ConfirmDialog bind:open={roleOpen} title={fmt(t.member.roleTitle, { name: target.username })} action="?/member"
		fields={{ user: target.userId, label: target.username }} confirmLabel={t.member.save} ready={nextRole !== target.role}>
		<div class="field">
			<label for="gmr-role">{t.members.role}</label>
			<select id="gmr-role" name="role" bind:value={nextRole}>
				{#each GROUP_ROLES as r (r)}<option value={r}>{roles[r]}</option>{/each}
			</select>
		</div>
		{#if target.idp}<p class="hint">{t.member.idpHint}</p>{/if}
	</ConfirmDialog>
	<ConfirmDialog bind:open={removeOpen} title={fmt(t.removeMember.title, { name: target.username })} action="?/removeMember"
		fields={{ user: target.userId, label: target.username }} confirmLabel={t.removeMember.confirm} danger>
		<p>{t.removeMember.body}</p>
		{#if target.idp}<p class="hint">{t.member.idpHint}</p>{/if}
	</ConfirmDialog>
{/if}

<style>
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 1rem 1.25rem;
		margin: 0.5rem 0 1.25rem;
	}
	.who {
		flex: 1 1 16rem;
		min-width: 0;
	}
	.who h1 {
		margin: 0 0 0.3rem;
	}
	.pad {
		padding: 1rem;
	}
	.badge {
		display: inline-block;
		padding: 0.05rem 0.5rem;
		border-radius: 999px;
		font-size: 0.75rem;
		font-weight: 600;
		background: var(--color-selected-bg);
		color: var(--color-primary);
		margin-inline-end: 0.35rem;
	}
</style>
