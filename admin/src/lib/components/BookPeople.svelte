<script lang="ts">
	// Everyone and every group that reaches a book, in one table with one role control (SPEC-ADMIN §2.11). What each row
	// offers comes from `allowed()`; a server without the member writes gets the read-only list it always had.
	import type { AdminVault, VaultMember, VaultRole } from '../admin.ts';
	import type { Grant, Group, MatrixRow } from '../enterprise.ts';
	import { shortId } from '../format.ts';
	import { fmt } from '../i18n/format.ts';
	import { i18n } from '../i18n/use.ts';
	import { type LookupItem, type PersonRow, type Via, allowed, hasMemberWrites, isSoleAdmin, peopleOf, roleChoices, unmanagedReason } from '../members.ts';
	import Avatar from './Avatar.svelte';
	import ConfirmDialog from './ConfirmDialog.svelte';
	import EmptyState from './EmptyState.svelte';
	import Icon from './Icon.svelte';
	import Lookup from './Lookup.svelte';
	import RoleDialog from './RoleDialog.svelte';
	import StatePill from './StatePill.svelte';

	type Props = {
		vault: AdminVault;
		members: readonly VaultMember[];
		roles: readonly VaultRole[];
		/** null without an organization, on a personal book, or when they could not be read (`grantsFailed`). */
		grants: readonly Grant[] | null;
		grantsFailed?: boolean;
		groups: readonly Group[];
		/** null when it was not or could not be read. */
		matrix: readonly MatrixRow[] | null;
		/** Usernames for people who are not direct members. */
		names: ReadonlyMap<string, string>;
		disabled: ReadonlySet<string>;
		/** The session's own account; null for an lpa_ token, which can only look. */
		self: string | null;
	};
	let { vault, members, roles, grants, grantsFailed = false, groups, matrix, names, disabled, self }: Props = $props();

	/** People who only come in through a group: past this many the matrix page takes over. */
	const MAX_INDIRECT = 100;

	const i = i18n();
	const t = $derived(i.t.members);
	const f = $derived(i.f);
	const reason = $derived(unmanagedReason(vault));
	const capable = $derived(hasMemberWrites(roles));
	const archived = $derived((matrix ?? []).some((r) => r.ceilings.includes('archived')));
	const writable = $derived(capable && reason === null && self !== null);
	const shared = $derived(vault.kind === 'group' || vault.kind === 'org');
	const grantable = $derived(shared && reason === null);
	const everyone = $derived(peopleOf(members, matrix, names));
	const indirect = $derived(everyone.filter((p) => p.direct === null));
	const people = $derived([...everyone.filter((p) => p.direct !== null), ...indirect.slice(0, MAX_INDIRECT)]);
	const hidden = $derived(indirect.length - Math.min(indirect.length, MAX_INDIRECT));
	const groupNames = $derived(new Map(groups.map((g) => [g.slug, g.name])));
	const directIds = $derived(new Set(members.map((m) => m.user.id)));
	const canJoin = $derived(grantable && self !== null && !archived && !directIds.has(self));
	const note = $derived(
		reason !== null ? t.notes[reason] : self === null ? t.notes.token : archived ? t.notes.archived : null
	);

	let addOpen = $state(false);
	let picked = $state<LookupItem | null>(null);
	let person = $state<PersonRow | null>(null);
	let roleOpen = $state(false);
	let removeOpen = $state(false);
	let grant = $state<Grant | null>(null);
	let grantOpen = $state(false);
	let ungrantOpen = $state(false);
	let newGrantOpen = $state(false);
	let subject = $state<'group' | 'org'>('group');
	let joinOpen = $state(false);

	const nameOf = (p: PersonRow) => p.username ?? shortId(p.id);
	const viaName = (v: Via) => (v.kind === 'org' ? t.org : (groupNames.get(v.slug) ?? v.slug));
	const viaText = (p: PersonRow) => p.via.map(viaName).join(', ');
	const can = (p: PersonRow) => {
		const out = allowed(
			{ self: p.id === self, owner: p.owner, disabled: disabled.has(p.id), soleAdmin: isSoleAdmin(p.direct?.id, roles), hasDirect: p.direct !== null },
			{ writable, archived }
		);
		// A disabled account already at the narrowest role has nothing left to choose.
		return out.set && disabled.has(p.id) && roleChoices(roles, p.direct?.id ?? null, true).length < 2 ? { ...out, set: false } : out;
	};
	function grantName(g: Grant): string {
		if (g.subjectKind === 'org') return i.t.vaults.detail.access.orgSubject;
		return g.group ? `${g.group.name} (${g.group.slug})` : i.t.vaults.detail.access.otherGroup;
	}
	const grantFields = (g: Grant): Record<string, string> => ({
		subject_kind: g.subjectKind,
		subject_id: g.subjectId ?? '',
		...(g.noInherit ? { no_inherit: 'on' } : {})
	});
	const blockPerson = (it: LookupItem) =>
		it.id === self ? t.picker.block.self : directIds.has(it.id) ? t.picker.block.direct : null;
</script>

<section class="block" aria-labelledby="book-people-title">
	<div class="card-head">
		<h2 id="book-people-title">{t.title}</h2>
		{#if vault.kind !== null}<a href="/acesso?cofre={vault.id}">{t.matrix}</a>{/if}
	</div>
	{#if note && (capable || shared)}<div class="banner" role="note"><Icon name={reason ? 'lock' : 'info'} /><p>{note}</p></div>{/if}
	{#if (writable && !archived) || grantable}
		<div class="row tools">
			{#if writable && !archived}
				<button class="btn small primary" type="button" onclick={() => { picked = null; addOpen = true; }}><Icon name="plus" size={14} /> {t.addPerson}</button>
			{/if}
			{#if grantable && self !== null && !archived}
				<button class="btn small" type="button" onclick={() => { subject = 'group'; newGrantOpen = true; }}><Icon name="plus" size={14} /> {t.addGroup}</button>
			{/if}
			{#if canJoin}
				<button class="btn small" type="button" onclick={() => (joinOpen = true)}>{i.t.vaults.detail.access.selfAdd}</button>
			{/if}
		</div>
	{/if}

	<div class="table-card">
		{#if people.length === 0 && !grants?.length}
			<EmptyState icon="users" title={t.empty} />
		{:else}
			<table class="table">
				<thead>
					<tr>
						<th scope="col">{t.who}</th>
						<th scope="col">{t.role}</th>
						<th scope="col">{t.reach}</th>
						<th scope="col">{t.joined}</th>
						<th scope="col"><span class="sr-only">{t.actions}</span></th>
					</tr>
				</thead>
				<tbody>
					{#each grants ?? [] as g (g.id)}
						<tr data-copy={g.id} data-own-keys data-testid="grant-row">
							<td class="primary">
								{#if g.subjectKind === 'group' && g.subjectId}
									<a class="row-link" href="/grupos/{g.subjectId}"><span class="glyph"><Icon name="users" size={16} /></span> {grantName(g)}</a>
								{:else}
									<span class="row-link"><span class="glyph"><Icon name="users" size={16} /></span> {grantName(g)}</span>
								{/if}
							</td>
							<td data-label={t.role}>{g.role}</td>
							<td data-label={t.reach} class="muted">{g.subjectKind === 'group' ? (g.noInherit ? t.noInherits : t.inherits) : '—'}</td>
							<td data-label={t.joined} class="muted">{f.formatDate(g.createdAt)}</td>
							<td class="actions">
								{#if grantable}
									{#if self !== null && !archived && (g.subjectKind === 'org' || g.subjectId)}
										<button class="btn small" type="button" data-key="r" data-opens-confirm onclick={() => { grant = g; grantOpen = true; }}>{t.change}</button>
									{/if}
									<button class="btn small danger" type="button" data-key="d" data-opens-confirm onclick={() => { grant = g; ungrantOpen = true; }}>{t.remove}</button>
								{/if}
							</td>
						</tr>
					{/each}
					{#each people as p (p.id)}
						{@const may = can(p)}
						<tr data-copy={p.id} data-own-keys data-testid="person-row">
							<td class="primary">
								<a class="row-link" href="/usuarios/{p.id}">
									<Avatar name={p.displayName || nameOf(p)} size={28} />
									<span>{nameOf(p)}{#if p.displayName}<span class="sub">{p.displayName}</span>{/if}</span>
								</a>
								{#if p.owner}<StatePill state="active" label={t.pills.owner} />{/if}
								{#if p.id === self}<StatePill state="neutral" label={t.pills.you} />{/if}
								{#if disabled.has(p.id)}<StatePill state="disabled" label={t.pills.disabled} />{/if}
								{#if !p.owner && writable && isSoleAdmin(p.direct?.id, roles)}<StatePill state="neutral" label={t.pills.soleAdmin} />{/if}
							</td>
							<td data-label={t.role}>{#if p.direct}{p.direct.name}{:else}<span class="muted">{t.noDirect}</span>{/if}</td>
							<td data-label={t.reach}>
								{#if p.level}{t.levels[p.level]}{:else if p.via.length === 0}—{/if}
								{#if p.via.length > 0}<span class="also">{fmt(p.direct ? t.also : t.by, { via: viaText(p) })}</span>{/if}
							</td>
							<td data-label={t.joined} class="muted">{p.joinedAt ? f.formatDate(p.joinedAt) : '—'}</td>
							<td class="actions">
								{#if may.set}
									<button class="btn small" type="button" data-key="r" data-opens-confirm onclick={() => { person = p; roleOpen = true; }}>{p.direct ? t.change : t.give}</button>
								{/if}
								{#if may.remove}
									<button class="btn small danger" type="button" data-key="d" data-opens-confirm onclick={() => { person = p; removeOpen = true; }}>{t.remove}</button>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</div>
	{#if hidden > 0}<p class="hint">{fmt(t.moreReach, { n: f.formatInt(hidden) })} <a href="/acesso?cofre={vault.id}">{t.seeAll}</a></p>{/if}
	{#if grantsFailed}<p class="hint">{t.notes.unavailable}</p>{/if}
	{#if capable && shared && matrix === null}<p class="hint">{t.notes.reachUnknown}</p>{/if}
	{#if vault.kind === 'standard' && reason === null}<p class="hint">{t.notes.standardGrants}</p>{/if}
	{#if roles.length > 0}
		<ul class="roles" aria-label={i.t.vaults.detail.members.rolesLabel}>
			{#each roles as r (r.id)}
				<li title={r.seed ? i.t.vaults.detail.members.seedRole : i.t.vaults.detail.members.customRole}>
					<strong>{r.name}</strong> <span class="muted">{f.formatInt(r.members)}</span>{#if !r.seed}<span class="custom">{i.t.vaults.detail.members.custom}</span>{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>

{#if writable && !archived}
	<RoleDialog bind:open={addOpen} title={fmt(t.dialog.addPerson, { book: vault.slug })} action="?/member" confirmLabel={t.dialog.addConfirm}
		{roles} ready={picked !== null} note={t.dialog.effect}>
		{#if addOpen}<Lookup source="/lookup/people" name="user" label={t.picker.person} hint={t.picker.personHint} bind:picked block={blockPerson} />{/if}
	</RoleDialog>
{/if}
{#if person && writable}
	<RoleDialog bind:open={roleOpen} title={fmt(person.direct ? t.dialog.change : t.dialog.give, { name: nameOf(person), book: vault.slug })}
		action="?/member" fields={{ user: person.id }} confirmLabel={person.direct ? t.dialog.changeConfirm : t.dialog.giveConfirm}
		{roles} current={person.direct?.id ?? null} disabled={disabled.has(person.id)} note={t.dialog.effect} />
	<ConfirmDialog bind:open={removeOpen} title={person.id === self ? fmt(t.removal.selfTitle, { book: vault.slug }) : fmt(t.removal.title, { name: nameOf(person), book: vault.slug })}
		action="?/removeMember" fields={{ user: person.id }} confirmLabel={t.remove} danger>
		{#if person.via.length > 0}
			<p class="banner warn">{fmt(t.removal.stays, { via: viaText(person) })}</p>
		{:else}
			<p>{matrix === null && shared ? t.removal.unknown : t.removal.loses}</p>
		{/if}
	</ConfirmDialog>
{/if}

{#if grantable}
	{#if grant}
		<RoleDialog bind:open={grantOpen} title={fmt(t.dialog.change, { name: grantName(grant), book: vault.slug })} action="?/grant"
			fields={grantFields(grant)} confirmLabel={t.dialog.changeConfirm} {roles} current={grant.roleId} note={t.dialog.groupEffect} />
		<ConfirmDialog bind:open={ungrantOpen} title={fmt(i.t.vaults.detail.access.removeTitle, { subject: grantName(grant) })} action="?/deleteGrant"
			fields={{ grant: grant.id }} confirmLabel={t.remove} danger>
			<p>{i.t.vaults.detail.access.removeBody}</p>
		</ConfirmDialog>
	{/if}
	<RoleDialog bind:open={newGrantOpen} title={fmt(t.dialog.grant, { book: vault.slug })} action="?/grant" confirmLabel={i.t.vaults.detail.access.grantConfirm}
		{roles} ready={subject === 'org' || groups.length > 0} note={i.t.vaults.detail.access.grantHint}>
		<fieldset class="subject">
			<legend class="label">{i.t.vaults.detail.access.subject}</legend>
			<label class="check"><input type="radio" name="subject_kind" value="group" bind:group={subject} /> {i.t.vaults.detail.access.groupSubject}</label>
			<label class="check"><input type="radio" name="subject_kind" value="org" bind:group={subject} /> {i.t.vaults.detail.access.orgSubject}</label>
		</fieldset>
		{#if subject === 'group'}
			<div class="field">
				<label for="gr-group">{i.t.vaults.detail.access.group}</label>
				<select id="gr-group" name="subject_id" required>
					{#each groups as g (g.id)}<option value={g.id}>{g.name} ({g.slug})</option>{/each}
				</select>
			</div>
			<label class="check"><input type="checkbox" name="no_inherit" /> {i.t.vaults.detail.access.noInherit}</label>
		{/if}
	</RoleDialog>
	{#if canJoin}
		<RoleDialog bind:open={joinOpen} title={fmt(i.t.vaults.detail.access.selfAddTitle, { slug: vault.slug })} action="?/selfAdd"
			confirmLabel={i.t.vaults.detail.access.selfAdd} {roles} note={i.t.vaults.detail.access.selfAddBody} danger />
	{/if}
{/if}

<style>
	.tools {
		gap: 0.5rem;
		margin-bottom: 0.6rem;
	}
	.glyph {
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		color: var(--color-secondary);
	}
	.also {
		display: block;
		font-size: 0.82rem;
		color: var(--color-text-dim);
	}
	.subject {
		border: 0;
		padding: 0;
		margin: 0 0 0.75rem;
	}
	.roles {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		margin: 0;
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
</style>
