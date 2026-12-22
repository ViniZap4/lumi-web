<script lang="ts">
	// Everyone and every group that reaches a book, in one table with one role control (SPEC-ADMIN §2.11). What each row
	// offers comes from `allowed()`; a server without the member writes gets the read-only list it always had.
	import { tick } from 'svelte';
	import type { AdminVault, VaultMember, VaultRole } from '../admin.ts';
	import type { Grant, Group, MatrixRow } from '../enterprise.ts';
	import { shortId } from '../format.ts';
	import { fmt } from '../i18n/format.ts';
	import { i18n } from '../i18n/use.ts';
	import { type LookupItem, type PersonRow, type Via, allowed, bookOffers, hasMemberWrites, isSoleAdmin, peopleOf, reachWords, roleChoices, sharedNames, unmanagedReason } from '../members.ts';
	import Disc from '#lib/components/Disc.svelte';
	import ConfirmDialog from './ConfirmDialog.svelte';
	import Lookup from './Lookup.svelte';
	import Named from './Named.svelte';
	import Panel from './Panel.svelte';
	import RoleButton from './RoleButton.svelte';
	import RoleDialog from './RoleDialog.svelte';
	import Row from './Row.svelte';
	import Rows from './Rows.svelte';
	import StatePill from './StatePill.svelte';

	type Props = {
		vault: AdminVault;
		members: readonly VaultMember[];
		roles: readonly VaultRole[];
		/** null without an organization, on a personal book, or when they could not be read (`grantsFailed`). */
		grants: readonly Grant[] | null;
		grantsFailed?: boolean;
		groups: readonly Group[];
		/** null when it could not be read, and on a personal book, where it is not asked for. */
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
	/** What a role lets do, in the one word the rows use; without the matrix every row says the role instead. */
	const levelWord = (id: string, name: string) => {
		const level = levelOf.get(id);
		return level && matrix !== null ? t.levels[level] : name;
	};
	const whatOf = (p: PersonRow) => (p.level ? t.levels[p.level] : (p.direct?.name ?? null));
	const twice = $derived(sharedNames(everyone.map((p) => p.displayName)));
	const cols = $derived([t.who, t.role, t.kind, t.actions]);
	const grantFields = (g: Grant): Record<string, string> => ({
		subject_kind: g.subjectKind,
		subject_id: g.subjectId ?? '',
		...(g.noInherit ? { no_inherit: 'on' } : {})
	});
	const blockPerson = (it: LookupItem) =>
		it.id === self ? t.picker.block.self : directIds.has(it.id) ? t.picker.block.direct : null;
</script>

{#snippet personRow(p: PersonRow)}
	{@const may = can(p)}
	{@const role = () => { person = p; roleOpen = true; }}
	{@const from = reachWords({ owner: p.owner, direct: p.direct !== null, groups: p.via.flatMap((v) => (v.kind === 'group' ? [viaName(v)] : [])), org: p.via.some((v) => v.kind === 'org'), ceilings: p.ceilings }, t)}
	{@const about = [from.full, p.direct ? `${t.role}: ${p.direct.name}` : '', p.joinedAt ? fmt(t.what.since, { date: f.formatDate(p.joinedAt) }) : ''].filter(Boolean).join(' · ')}
	<Row label={p.displayName || nameOf(p)} {about} opens data-copy={p.id} data-kind={p.direct ? 'person' : 'indirect'} data-testid="person-row" actions={[
		...(may.set ? [{ label: p.direct ? t.changeRole : t.give, inValue: true, run: role }] : []),
		...(may.remove ? [{ label: t.remove, key: 'd', danger: true, run: () => { person = p; removeOpen = true; } }] : [])
	]}>
		{#snippet icon()}<Disc name={p.displayName || nameOf(p)} off={disabled.has(p.id)} />{/snippet}
		<a class="row-link" href="/usuarios/{p.id}" title="@{nameOf(p)}">{#if twice.has(p.displayName)}<Named name={p.displayName} id={nameOf(p)} person />{:else}{p.displayName || nameOf(p)}{/if}</a>{#if p.id === self}<StatePill state="neutral" label={t.pills.you} />{/if}
		{#if disabled.has(p.id)}<StatePill state="disabled" label={t.pills.disabled} />{/if}
		{#if !p.owner && writable && isSoleAdmin(p.direct?.id, roles)}<StatePill state="neutral" label={t.pills.soleAdmin} />{/if}
		{#snippet value()}{#if may.set}<RoleButton role={whatOf(p)} give={p.direct === null} onclick={role} />{:else}{whatOf(p) ?? ''}{/if}{/snippet}
		{#snippet why()}<span class="one" title={about} aria-hidden="true">{from.short}</span><span class="sr-only">{about}</span>{/snippet}
	</Row>
{/snippet}

<Panel id="book-people-title" title={t.title} link={vault.kind === null ? undefined : { href: `/acesso?cofre=${vault.id}`, label: t.matrix }}>
	{#if note && (capable || shared)}<p role="note">{note}</p>{/if}
	{#if people.length === 0 && !grants?.length}
		<p>{t.empty}</p>
	{:else}
		<Rows {cols} end="actions">
			{#each people as p (p.id)}{@render personRow(p)}{/each}
			{#each grants ?? [] as g (g.id)}
				{@const settable = grantable && self !== null && !archived && (g.subjectKind === 'org' || g.subjectId !== null)}
				{@const role = () => { grant = g; grantOpen = true; }}
				{@const about = `${grantWhat(g)} · ${t.role}: ${g.role}`}
				{@const group = g.subjectKind === 'group' ? g.subjectId : null}
				<Row label={grantName(g)} {about} opens={group !== null} data-copy={g.id} data-kind="grant" data-testid="grant-row" actions={[
					...(settable ? [{ label: t.changeRole, inValue: true, run: role }] : []),
					...(grantable ? [{ label: t.remove, key: 'd', danger: true, run: () => { grant = g; ungrantOpen = true; } }] : [])
				]}>
					{#snippet icon()}<Disc square icon={g.subjectKind === 'org' ? 'org' : 'users'} />{/snippet}
					{#if group}<a class="row-link" href="/grupos/{group}">{grantName(g)}</a>{:else}{grantName(g)}{/if}
					{#snippet value()}{#if settable}<RoleButton role={levelWord(g.roleId, g.role)} onclick={role} />{:else}{levelWord(g.roleId, g.role)}{/if}{/snippet}
					{#snippet why()}<span class="one" title={about} aria-hidden="true">{grantWhat(g)}</span><span class="sr-only">{about}</span>{/snippet}
				</Row>
			{/each}
		</Rows>
	{/if}
	{#if indirect.length > 0}
		<details class="indirect">
			<summary>{f.plural(t.indirect, indirect.length)}</summary>
			<Rows {cols} end="actions">{#each indirect.slice(0, MAX_INDIRECT) as p (p.id)}{@render personRow(p)}{/each}</Rows>
			{#if indirect.length > MAX_INDIRECT}<a class="all" href="/acesso?cofre={vault.id}">{t.seeAll}</a>{/if}
		</details>
	{/if}
	{#if grantsFailed}<p>{t.notes.unavailable}</p>{/if}
	{#if capable && vault.kind !== 'personal' && matrix === null}<p>{t.notes.reachUnknown}</p>{/if}
	{#if vault.kind === 'standard' && reason === null}<p>{t.notes.standardGrants}</p>{/if}
</Panel>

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
	.indirect summary {
		padding: 9px var(--inset) 11px;
		border-top: 1px solid var(--hairline-soft);
		color: var(--ink-3);
		cursor: pointer;
	}
	.indirect summary:hover {
		color: var(--ink-1);
	}
	.all {
		display: inline-block;
		padding: 6px var(--inset) 10px;
	}
	.subject {
		border: 0;
		padding: 0;
		margin: 0 0 0.75rem;
	}
</style>
