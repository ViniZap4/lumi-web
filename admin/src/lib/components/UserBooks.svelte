<script lang="ts">
	// Every book a person reaches, with the direct role, what comes through groups and the organization, and the
	// result (SPEC-ADMIN §2.11, GET /users/{id}/books). Same role control and same rules as the book's page.
	import type { AdminUser, UserBook, UserBooks, VaultRole } from '../admin.ts';
	import { fmt } from '../i18n/format.ts';
	import { i18n } from '../i18n/use.ts';
	import { type LookupItem, allowed, reachWords, remainingVia, sharedNames } from '../members.ts';
	import { LIST_PARAM, besideHref } from '../panes.ts';
	import ConfirmDialog from './ConfirmDialog.svelte';
	import EmptyState from './EmptyState.svelte';
	import Icon from './Icon.svelte';
	import Lookup from './Lookup.svelte';
	import Named from './Named.svelte';
	import Pager from './Pager.svelte';
	import Panel from './Panel.svelte';
	import RoleButton from './RoleButton.svelte';
	import RoleDialog from './RoleDialog.svelte';
	import Row from './Row.svelte';
	import Rows from './Rows.svelte';

	type Props = {
		user: AdminUser;
		books: UserBooks;
		q: string;
		/** The session's own account; null for an lpa_ token, which can only look. */
		self: string | null;
		/** "Dar acesso" lives in the page header. */
		addOpen?: boolean;
		/** What the list of people beside it shows, so a search here leaves it alone. */
		list?: string;
	};
	let { user, books, q, self, addOpen = $bindable(false), list = '' }: Props = $props();

	const i = i18n();
	const t = $derived(i.t.members);
	const isSelf = $derived(user.id === self);
	const disabled = $derived(user.state === 'disabled');
	const note = $derived(self === null ? t.notes.token : isSelf ? t.notes.self : disabled ? t.notes.disabled : null);

	let picked = $state<LookupItem | null>(null);
	let book = $state<UserBook | null>(null);
	let roleOpen = $state(false);
	let removeOpen = $state(false);
	let roles = $state<VaultRole[] | null | 'failed'>(null);
	let run = 0;

	const can = (b: UserBook) =>
		allowed(
			{ self: isSelf, owner: b.owner, disabled, soleAdmin: false, hasDirect: b.direct !== null },
			{ writable: self !== null && b.unmanaged === null, archived: b.ceilings.includes('archived') }
		);

	/** The roles belong to the book, so they are read when one is chosen. */
	async function loadRoles(vault: string) {
		const mine = ++run;
		roles = null;
		let found: VaultRole[] | 'failed' = 'failed';
		try {
			const res = await fetch(`/lookup/roles?vault=${encodeURIComponent(vault)}`);
			if (res.ok && !res.redirected) found = ((await res.json()) as { roles: VaultRole[] }).roles;
		} catch {
			found = 'failed';
		}
		if (mine === run) roles = found;
	}
	$effect.pre(() => {
		if (!addOpen) return;
		picked = null;
		roles = null;
	});
	$effect(() => {
		if (addOpen && picked) void loadRoles(picked.id);
	});
	const blockBook = (it: LookupItem) =>
		books.items.some((b) => b.vault.id === it.id && b.direct !== null) ? t.picker.block.direct : null;
	const twice = $derived(sharedNames(books.items.map((b) => b.vault.name)));
</script>

<Panel id="user-books-title" title={t.person.title} count={`${books.items.length}${books.next ? '+' : ''}`} link={{ href: `/acesso?usuario=${user.id}`, label: t.matrix }} data-testid="user-books">
	{#if note}<p role="note">{note}</p>{/if}
	{#if q || books.next}
		<form method="GET" class="find" role="search">
			{#if list}<input type="hidden" name={LIST_PARAM} value={list} />{/if}
			<label class="sr-only" for="ub-filter">{t.person.searchLabel}</label>
			<input id="ub-filter" name="busca" type="search" placeholder={t.person.searchPlaceholder} value={q} maxlength="64" autocomplete="off" spellcheck="false" />
		</form>
	{/if}
	{#if books.items.length === 0}
		<EmptyState title={q ? t.person.emptySearchTitle : t.person.emptyTitle} description={q ? undefined : t.person.emptyDesc}>
			{#if q}<a class="btn small" href={besideHref(`/usuarios/${user.id}`, list)}>{t.person.clear}</a>{/if}
		</EmptyState>
	{:else}
		<Rows cols={[t.book, t.person.direct, t.person.via, t.actions]} end="actions">
			{#each books.items as b (b.vault.id)}
				{@const may = can(b)}
				{@const from = reachWords({ owner: b.owner, direct: b.direct !== null, groups: b.groups.map((g) => g.group.name), org: b.org !== null, ceilings: b.ceilings }, t)}
				{@const role = () => { book = b; void loadRoles(b.vault.id); roleOpen = true; }}
				{@const about = [from.full, b.direct ? `${t.role}: ${b.direct.name}` : '', b.unmanaged ? t.notes[b.unmanaged] : ''].filter(Boolean).join(' · ')}
				<Row label={b.vault.name || b.vault.slug} {about} opens data-copy={b.vault.id} data-testid="user-book-row" actions={[
					...(may.set ? [{ label: b.direct ? t.changeRole : t.give, inValue: true, run: role }] : []),
					...(may.remove ? [{ label: t.remove, key: 'd', danger: true, run: () => { book = b; removeOpen = true; } }] : [])
				]}>
					{#snippet icon()}<span class="glyph"><Icon name="book" /></span>{/snippet}
					<a class="row-link" href="/cofres/{b.vault.id}" title={b.vault.slug}>{#if twice.has(b.vault.name)}<Named name={b.vault.name} id={b.vault.slug} />{:else}{b.vault.name || b.vault.slug}{/if}</a>
					{#snippet value()}{#if may.set}<RoleButton role={t.levels[b.level]} give={b.direct === null} onclick={role} />{:else}{t.levels[b.level]}{/if}{/snippet}
					{#snippet why()}<span class="one" title={about} aria-hidden="true">{from.short}</span><span class="sr-only">{about}</span>{/snippet}
				</Row>
			{/each}
		</Rows>
	{/if}
	<Pager next={books.next} label={t.person.pager} />
</Panel>

<RoleDialog bind:open={addOpen} title={fmt(t.dialog.addBook, { name: user.username })} action="?/bookRole" confirmLabel={t.dialog.addConfirm}
	roles={picked ? roles : []} ready={picked !== null} effects={Object.values(t.dialog.effect)}>
	{#if addOpen}<Lookup source="/lookup/books" name="vault" label={t.picker.book} hint={t.picker.bookHint} bind:picked block={blockBook} />{/if}
</RoleDialog>
{#if book}
	{@const via = remainingVia(book, t.org)}
	<RoleDialog bind:open={roleOpen} title={fmt(book.direct ? t.dialog.change : t.dialog.give, { name: user.username, book: book.vault.slug })}
		action="?/bookRole" fields={{ vault: book.vault.id }} confirmLabel={book.direct ? t.dialog.changeConfirm : t.dialog.giveConfirm}
		{roles} current={book.direct?.id ?? null} {disabled} effects={Object.values(t.dialog.effect)} />
	<ConfirmDialog bind:open={removeOpen} title={isSelf ? fmt(t.removal.selfTitle, { book: book.vault.slug }) : fmt(t.removal.title, { name: user.username, book: book.vault.slug })}
		action="?/bookRemove" fields={{ vault: book.vault.id }} confirmLabel={t.remove} danger
		effects={via.length > 0 ? [{ warn: fmt(t.removal.stays, { via: via.join(', ') }) }, t.removal.staysHow] : [t.removal.loses, t.removal.notes]} />
{/if}
