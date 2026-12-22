<script lang="ts">
	import Disc from '#lib/components/Disc.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import MoreMenu, { type MoreItem } from '#lib/components/MoreMenu.svelte';
	import Named from '#lib/components/Named.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import RoleButton from '#lib/components/RoleButton.svelte';
	import Row from '#lib/components/Row.svelte';
	import Rows from '#lib/components/Rows.svelte';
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
	const more = $derived<MoreItem[]>([
		{ label: t.edit.open, run: () => (editing = true) },
		{ label: t.move.open, run: () => (moving = true) },
		{ label: t.remove.open, key: 'd', danger: true, run: () => (deleting = true) }
	]);
</script>

<svelte:head>
	<title>{fmt(t.pageTitle, { name: g.name })} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader title={g.name} id={g.slug} subtitle={g.description}
	back={[{ href: '/grupos', label: i.t.groups.title }, ...data.path.map((p) => ({ href: `/grupos/${p.id}`, label: p.name }))]}>
	{#snippet lead()}<Disc big square icon="users" />{/snippet}
	{#snippet actions()}
		<button class="btn" type="button" data-key="a" data-opens-confirm disabled={!data.person} onclick={() => (adding = true)}>{t.members.add}</button>
		<MoreMenu label={g.name} items={more} />
	{/snippet}
</PageHeader>

{#if !data.person}
	<div class="banner warn" role="note"><Icon name="info" /><p>{i.t.org.tokenNotice}</p></div>
{/if}

<Panel id="group-members" title={t.members.title} count={data.members.length || undefined}>
	{#if data.members.length === 0}
		<p>{t.members.empty}. {t.members.emptyDesc}</p>
	{:else}
		<Rows cols={[t.members.user, t.members.role, t.members.source, t.members.actions]} end="actions">
			{#each data.members as m (m.userId)}
				{@const role = () => changeRole(m)}
				<Row label={m.displayName || m.username} opens data-copy={m.userId} actions={data.person ? [
					{ label: t.members.changeRole, key: 'r', inValue: true, run: role },
					{ label: t.members.remove, key: 'd', danger: true, run: () => remove(m) }
				] : []}>
					{#snippet icon()}<Disc name={m.displayName || m.username} />{/snippet}
					<a class="row-link" href="/usuarios/{m.userId}"><Named name={m.displayName} id={m.username} person /></a>
					{#snippet value()}{#if data.person}<RoleButton role={roles[m.role]} onclick={role} />{:else}{roles[m.role]}{/if}{/snippet}
					{#snippet why()}{#if m.idp}<span title={t.members.idpTitle}>{t.members.idp}</span>{/if}{#if m.idp && m.manual}{' · '}{/if}{#if m.manual}{t.members.manual}{/if} · {f.formatDate(m.addedAt)}{/snippet}
				</Row>
			{/each}
		</Rows>
	{/if}
</Panel>

<Panel id="group-books" title={t.books.title} count={data.books?.length || undefined} link={{ href: `/acesso?grupo=${g.id}`, label: t.access }}>
	{#if data.books === null}
		<p>{t.books.unavailable}</p>
	{:else if data.books.length === 0}
		<p>{t.books.empty}. {t.books.emptyDesc}</p>
	{:else}
		<Rows end="arrow">
			{#each data.books as b (b.id)}
				<Row opens data-copy={b.id}>
					{#snippet icon()}<span class="glyph"><Icon name="book" /></span>{/snippet}
					<a class="row-link" href="/cofres/{b.id}">{b.name || b.slug || shortId(b.id)}</a>
					{#snippet value()}{f.plural(t.books.people, b.members)}{/snippet}
				</Row>
			{/each}
		</Rows>
	{/if}
</Panel>

{#if data.children.length > 0}
	<Panel id="group-children" title={t.children.title} count={data.children.length}>
		<Rows end="arrow">
			{#each data.children as c (c.id)}
				<Row opens data-copy={c.id}>
					{#snippet icon()}<span class="glyph"><Icon name="users" /></span>{/snippet}
					<a class="row-link" href="/grupos/{c.id}"><Named name={c.name} id={c.slug} /></a>
					{#snippet value()}{f.plural(t.children.members, c.members)}{/snippet}
				</Row>
			{/each}
		</Rows>
	</Panel>
{/if}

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
