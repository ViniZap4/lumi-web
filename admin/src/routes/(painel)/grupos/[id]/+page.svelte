<script lang="ts">
	import Disc from '#lib/components/Disc.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Named from '#lib/components/Named.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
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

<PageHeader title={g.name} id={g.slug} subtitle={g.description}
	back={[{ href: '/grupos', label: i.t.groups.title }, ...data.path.map((p) => ({ href: `/grupos/${p.id}`, label: p.name }))]}>
	{#snippet actions()}
		<a class="btn" href="/acesso?grupo={g.id}">{t.access}</a>
		<button class="btn" type="button" onclick={() => (editing = true)}>{t.edit.open}</button>
		<button class="btn" type="button" onclick={() => (moving = true)}>{t.move.open}</button>
		<button class="btn danger" type="button" onclick={() => (deleting = true)}>{t.remove.open}</button>
	{/snippet}
</PageHeader>

{#if !data.person}
	<div class="banner warn" role="note"><Icon name="info" /><p>{i.t.org.tokenNotice}</p></div>
{/if}

<section class="block" aria-labelledby="group-members">
	<div class="card-head">
		<h2 id="group-members">{t.members.title}</h2>
		<button class="btn small" type="button" data-key="a" data-opens-confirm disabled={!data.person} onclick={() => (adding = true)}>
			{t.members.add} <kbd aria-hidden="true">a</kbd>
		</button>
	</div>
	<div class="table-card">
		{#if data.members.length === 0}
			<EmptyState title={t.members.empty} description={t.members.emptyDesc} />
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
									<span class="said"><Disc name={m.displayName || m.username} /><a class="row-link" href="/usuarios/{m.userId}"><Named name={m.displayName} id={m.username} person /></a></span>
								</td>
								<td data-label={t.members.role}><StatePill state={tone(m.role)} label={roles[m.role]} /></td>
								<td data-label={t.members.source}>
									{#if m.idp}<span class="badge" title={t.members.idpTitle}>{t.members.idp}</span>{/if}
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

<section class="block" aria-labelledby="group-books">
	<div class="card-head">
		<h2 id="group-books">{t.books.title}</h2>
		<a href="/acesso?grupo={g.id}">{t.access}</a>
	</div>
	<div class="table-card">
		{#if data.books === null}
			<p class="muted pad">{t.books.unavailable}</p>
		{:else if data.books.length === 0}
			<EmptyState title={t.books.empty} description={t.books.emptyDesc} />
		{:else}
			<table class="table">
				<tbody>
					{#each data.books as b (b.id)}
						<tr data-copy={b.id}>
							<td class="primary"><span class="said"><Disc square icon="book" /><a class="row-link" href="/cofres/{b.id}">{b.name || b.slug || shortId(b.id)}</a></span></td>
							<td class="num">{f.plural(t.books.people, b.members)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</div>
</section>

<section class="block" aria-labelledby="group-children">
	<h2 id="group-children">{t.children.title}</h2>
	<div class="table-card">
		{#if data.children.length === 0}
			<EmptyState title={t.children.empty} />
		{:else}
			<table class="table">
				<tbody>
					{#each data.children as c (c.id)}
						<tr data-copy={c.id}>
							<td class="primary"><a class="row-link" href="/grupos/{c.id}"><Named name={c.name} id={c.slug} /></a></td>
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
	.pad {
		padding: 1rem;
	}
	.badge {
		display: inline-block;
		padding: 0.05rem 0.5rem;
		border-radius: 999px;
		font-size: 0.75rem;
		font-weight: 600;
		background: var(--tint-hover);
		color: var(--color-primary);
		margin-inline-end: 0.35rem;
	}
</style>
