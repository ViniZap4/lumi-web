<script lang="ts">
	// Everyone and every group that reaches a book, in one table with one role control (SPEC-ADMIN §2.11). What each row
	// offers comes from `allowed()`; a server without the member writes gets the read-only list it always had.
	import { tick } from 'svelte';
	import type { AdminVault, VaultMember, VaultRole } from '../admin.ts';
	import type { Grant, Group, MatrixRow } from '../enterprise.ts';
	import { shortId } from '../format.ts';
	import { fmt } from '../i18n/format.ts';
	import { i18n } from '../i18n/use.ts';
	import { type LookupItem, type PersonRow, type Via, allowed, bookOffers, hasMemberWrites, isSoleAdmin, peopleOf, roleChoices, unmanagedReason } from '../members.ts';
	import Disc from '#lib/components/Disc.svelte';
	import ConfirmDialog from './ConfirmDialog.svelte';
	import EmptyState from './EmptyState.svelte';
	import Icon from './Icon.svelte';
	import Lookup from './Lookup.svelte';
	import Named from './Named.svelte';
	import RoleButton from './RoleButton.svelte';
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
		/** "Dar acesso" and "Entrar no livro" live in the page header. */
		giveOpen?: boolean;
		joinOpen?: boolean;
	};
	let { vault, members, roles, grants, grantsFailed = false, groups, matrix, names, disabled, self, giveOpen = $bindable(false), joinOpen = $bindable(false) }: Props = $props();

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
	/** Owner first, then the server's order. */
	const people = $derived(everyone.filter((p) => p.direct !== null).sort((a, b) => Number(b.owner) - Number(a.owner)));
	const groupNames = $derived(new Map(groups.map((g) => [g.slug, g.name])));
	const directIds = $derived(new Set(members.map((m) => m.user.id)));
	const offers = $derived(bookOffers({ vault, members, roles, matrix, self }));
	const levelOf = $derived(new Map(roles.map((r) => [r.id, r.level])));
	const note = $derived(
		reason !== null ? t.notes[reason] : self === null ? t.notes.token : archived ? t.notes.archived : null
	);

	let picked = $state<LookupItem | null>(null);
	let person = $state<PersonRow | null>(null);
	let roleOpen = $state(false);
	let removeOpen = $state(false);
	let grant = $state<Grant | null>(null);
	let grantOpen = $state(false);
	let ungrantOpen = $state(false);
	let subject = $state<'person' | 'group' | 'org'>('person');
	let give = $state<HTMLDivElement>();

	$effect.pre(() => {
		if (!giveOpen) return;
		picked = null;
		subject = bookOffers({ vault, members, roles, matrix, self }).person ? 'person' : 'group';
	});
	// Typing starts right away; the kinds are one Shift+Tab before.
	$effect(() => {
		if (giveOpen) void tick().then(() => give?.querySelector<HTMLElement>('[role="combobox"]')?.focus());
	});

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
		if (g.subjectKind === 'org') return t.everyone;
		return g.group?.name ?? i.t.vaults.detail.access.otherGroup;
	}
	function grantWhat(g: Grant): string {
		if (g.subjectKind === 'org') return t.what.noGuests;
		const n = groups.find((x) => x.id === g.subjectId)?.members;
		const what = n === undefined ? t.what.groupOnly : f.plural(t.what.group, n);
		return g.noInherit ? `${what}, ${t.what.direct}` : `${what} ${t.what.subgroups}`;
	}
	/** Said when the role on the row is not the whole story: none of their own, a ceiling, or a group that gives more. */
	function effective(p: PersonRow): string | null {
		const own = p.direct ? levelOf.get(p.direct.id) : null;
		return p.level && p.level !== own ? fmt(t.effective, { level: t.levels[p.level].toLocaleLowerCase(i.locale) }) : null;
	}
	const grantFields = (g: Grant): Record<string, string> => ({
		subject_kind: g.subjectKind,
		subject_id: g.subjectId ?? '',
		...(g.noInherit ? { no_inherit: 'on' } : {})
	});
	const blockPerson = (it: LookupItem) =>
		it.id === self ? t.picker.block.self : directIds.has(it.id) ? t.picker.block.direct : null;
</script>

{#snippet headings()}
	<tr>
		<th scope="col">{t.who}</th>
		<th scope="col">{t.role}</th>
		<th scope="col" class="end">{t.kind}</th>
		<th scope="col"><span class="sr-only">{t.actions}</span></th>
	</tr>
{/snippet}

{#snippet personRow(p: PersonRow)}
	{@const may = can(p)}
	{@const now = p.direct || may.set ? effective(p) : null}
	<tr data-copy={p.id} data-kind={p.direct ? 'person' : 'indirect'} data-testid="person-row">
		<td class="primary">
			<span class="said"><Disc name={p.displayName || nameOf(p)} off={disabled.has(p.id)} /><a class="row-link" href="/usuarios/{p.id}"><Named name={p.displayName} id={nameOf(p)} person /></a></span>
			{#if disabled.has(p.id)}<StatePill state="disabled" label={t.pills.disabled} />{/if}
			{#if !p.owner && writable && isSoleAdmin(p.direct?.id, roles)}<StatePill state="neutral" label={t.pills.soleAdmin} />{/if}
		</td>
		<td class="role">
			{#if may.set}<RoleButton role={p.direct?.name ?? null} onclick={() => { person = p; roleOpen = true; }} />
			{:else if p.direct}{p.direct.name}
			{:else if p.level}<span class="muted">{t.levels[p.level]}</span>{/if}
			{#if now}<span class="muted now">{now}</span>{/if}
		</td>
		<td class="end muted">
			{[p.owner ? t.pills.owner : p.id === self ? t.pills.you : p.direct ? t.what.person : '', p.via.length ? fmt(p.direct ? t.also : t.by, { via: viaText(p) }) : '', p.joinedAt && !p.owner ? fmt(t.what.since, { date: f.formatDate(p.joinedAt) }) : ''].filter(Boolean).join(', ')}
		</td>
		<td class="actions">
			{#if may.remove}
				<button class="btn small ghost remove" type="button" data-key="d" data-opens-confirm onclick={() => { person = p; removeOpen = true; }}>{t.remove}</button>
			{/if}
		</td>
	</tr>
{/snippet}

<section class="block" aria-labelledby="book-people-title">
	<div class="card-head">
		<h2 id="book-people-title">{t.title}</h2>
		{#if vault.kind !== null}<a href="/acesso?cofre={vault.id}">{t.matrix}</a>{/if}
	</div>
	{#if note && (capable || shared)}<div class="banner" role="note"><Icon name={reason ? 'lock' : 'info'} /><p>{note}</p></div>{/if}
	<div class="table-card">
		{#if people.length === 0 && !grants?.length}
			<EmptyState title={t.empty} />
		{:else}
			<table class="table">
				<thead>{@render headings()}</thead>
				<tbody>
					{#each people as p (p.id)}{@render personRow(p)}{/each}
					{#each grants ?? [] as g (g.id)}
						<tr data-copy={g.id} data-kind="grant" data-testid="grant-row">
							<td class="primary">
								<span class="said"><Disc square icon={g.subjectKind === 'org' ? 'org' : 'users'} />{#if g.subjectKind === 'group' && g.subjectId}
									<a class="row-link" href="/grupos/{g.subjectId}">{grantName(g)}</a>
								{:else}
									<span class="row-link">{grantName(g)}</span>
								{/if}</span>
							</td>
							<td class="role">
								{#if grantable && self !== null && !archived && (g.subjectKind === 'org' || g.subjectId)}
									<RoleButton role={g.role} onclick={() => { grant = g; grantOpen = true; }} />
								{:else}{g.role}{/if}
							</td>
							<td class="end muted">{grantWhat(g)}</td>
							<td class="actions">
								{#if grantable}
									<button class="btn small ghost remove" type="button" data-key="d" data-opens-confirm onclick={() => { grant = g; ungrantOpen = true; }}>{t.remove}</button>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</div>
	{#if indirect.length > 0}
		<details class="indirect">
			<summary>{f.plural(t.indirect, indirect.length)}</summary>
			<table class="table">
				<thead class="sr-only">{@render headings()}</thead>
				<tbody>{#each indirect.slice(0, MAX_INDIRECT) as p (p.id)}{@render personRow(p)}{/each}</tbody>
			</table>
			{#if indirect.length > MAX_INDIRECT}<p class="hint"><a href="/acesso?cofre={vault.id}">{t.seeAll}</a></p>{/if}
		</details>
	{/if}
	{#if grantsFailed}<p class="hint">{t.notes.unavailable}</p>{/if}
	{#if capable && shared && matrix === null}<p class="hint">{t.notes.reachUnknown}</p>{/if}
	{#if vault.kind === 'standard' && reason === null}<p class="hint">{t.notes.standardGrants}</p>{/if}
</section>

{#if offers.person || offers.grant}
	{@const access = i.t.vaults.detail.access}
	<RoleDialog bind:open={giveOpen} title={fmt(t.dialog.access, { book: vault.name || vault.slug })} action={subject === 'person' ? '?/member' : '?/grant'} confirmLabel={t.dialog.addConfirm}
		{roles} ready={subject === 'person' ? picked !== null : subject === 'org' || groups.length > 0} effects={Object.values(subject === 'person' ? t.dialog.effect : t.dialog.groupEffect)}>
		<div bind:this={give}>
			{#if offers.grant}
				<fieldset class="subject">
					<legend class="label">{t.dialog.subject}</legend>
					{#if offers.person}<label class="check"><input type="radio" name="subject_kind" value="person" bind:group={subject} /> {t.dialog.person}</label>{/if}
					<label class="check"><input type="radio" name="subject_kind" value="group" bind:group={subject} /> {access.groupSubject}</label>
					<label class="check"><input type="radio" name="subject_kind" value="org" bind:group={subject} /> {access.orgSubject}</label>
				</fieldset>
			{/if}
			{#if subject === 'person'}
				{#if giveOpen}<Lookup source="/lookup/people" name="user" label={t.picker.person} hint={t.picker.personHint} bind:picked block={blockPerson} />{/if}
			{:else if subject === 'group'}
				<div class="field">
					<label for="gr-group">{access.group}</label>
					<select id="gr-group" name="subject_id" required>
						{#each groups as g (g.id)}<option value={g.id}>{g.name} ({g.slug})</option>{/each}
					</select>
				</div>
				<label class="check"><input type="checkbox" name="no_inherit" /> {access.noInherit}</label>
			{/if}
		</div>
	</RoleDialog>
{/if}
{#if person && writable}
	<RoleDialog bind:open={roleOpen} title={fmt(person.direct ? t.dialog.change : t.dialog.give, { name: nameOf(person), book: vault.slug })}
		action="?/member" fields={{ user: person.id }} confirmLabel={person.direct ? t.dialog.changeConfirm : t.dialog.giveConfirm}
		{roles} current={person.direct?.id ?? null} disabled={disabled.has(person.id)} effects={Object.values(t.dialog.effect)} />
	<ConfirmDialog bind:open={removeOpen} title={person.id === self ? fmt(t.removal.selfTitle, { book: vault.slug }) : fmt(t.removal.title, { name: nameOf(person), book: vault.slug })}
		action="?/removeMember" fields={{ user: person.id }} confirmLabel={t.remove} danger
		effects={person.via.length > 0
			? [{ warn: fmt(t.removal.stays, { via: viaText(person) }) }, t.removal.staysHow]
			: matrix === null && shared ? [t.removal.unknown, t.removal.unknownHow] : [t.removal.loses, t.removal.notes]} />
{/if}

{#if grantable}
	{#if grant}
		<RoleDialog bind:open={grantOpen} title={fmt(t.dialog.change, { name: grantName(grant), book: vault.slug })} action="?/grant"
			fields={grantFields(grant)} confirmLabel={t.dialog.changeConfirm} {roles} current={grant.roleId} effects={Object.values(t.dialog.groupEffect)} />
		<ConfirmDialog bind:open={ungrantOpen} title={fmt(i.t.vaults.detail.access.removeTitle, { subject: grantName(grant) })} action="?/deleteGrant"
			fields={{ grant: grant.id }} confirmLabel={t.remove} danger
			effects={[i.t.vaults.detail.access.removeBody]} />
	{/if}
	{#if offers.join}
		<RoleDialog bind:open={joinOpen} title={fmt(i.t.vaults.detail.access.selfAddTitle, { slug: vault.slug })} action="?/selfAdd"
			confirmLabel={i.t.vaults.detail.access.selfAdd} {roles} effects={Object.values(i.t.vaults.detail.access.selfAddEffects)} danger />
	{/if}
{/if}

<style>
	.end {
		text-align: right;
	}
	.now {
		margin-left: 0.5rem;
		font-size: 12px;
	}
	@media (min-width: 720px) {
		.actions {
			width: 1%;
		}
	}
	.remove {
		color: var(--ink-3);
	}
	.remove:is(:hover, :focus-visible),
	:global(tr[data-cursor]) .remove {
		color: var(--color-error);
	}
	.indirect {
		margin: 0 0 1rem;
	}
	.indirect summary {
		padding: 6px var(--inset);
		color: var(--ink-3);
		cursor: pointer;
	}
	.subject {
		border: 0;
		padding: 0;
		margin: 0 0 0.75rem;
	}
</style>
