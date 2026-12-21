<script lang="ts">
	// Every book a person reaches, with the direct role, what comes through groups and the organization, and the
	// result (SPEC-ADMIN §2.11, GET /users/{id}/books). Same role control and same rules as the book's page.
	import type { AdminUser, UserBook, UserBooks, VaultRole } from '../admin.ts';
	import { fmt } from '../i18n/format.ts';
	import { i18n } from '../i18n/use.ts';
	import { type LookupItem, allowed, remainingVia } from '../members.ts';
	import ConfirmDialog from './ConfirmDialog.svelte';
	import EmptyState from './EmptyState.svelte';
	import Icon from './Icon.svelte';
	import Lookup from './Lookup.svelte';
	import Pager from './Pager.svelte';
	import RoleDialog from './RoleDialog.svelte';
	import StatePill from './StatePill.svelte';

	type Props = {
		user: AdminUser;
		books: UserBooks;
		q: string;
		/** The session's own account; null for an lpa_ token, which can only look. */
		self: string | null;
	};
	let { user, books, q, self }: Props = $props();

	const i = i18n();
	const t = $derived(i.t.members);
	const isSelf = $derived(user.id === self);
	const disabled = $derived(user.state === 'disabled');
	const note = $derived(self === null ? t.notes.token : isSelf ? t.notes.self : disabled ? t.notes.disabled : null);

	let addOpen = $state(false);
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
	$effect(() => {
		if (addOpen && picked) void loadRoles(picked.id);
	});
	const blockBook = (it: LookupItem) =>
		books.items.some((b) => b.vault.id === it.id && b.direct !== null) ? t.picker.block.direct : null;
	const ceilings = $derived(i.t.access.ceilings as Record<string, string>);
</script>

<section class="block" aria-labelledby="user-books-title" data-testid="user-books">
	<div class="card-head">
		<h2 id="user-books-title">{t.person.title}</h2>
		<a href="/acesso?usuario={user.id}">{t.matrix}</a>
	</div>
	{#if note}<div class="banner" role="note"><Icon name="info" /><p>{note}</p></div>{/if}
	<div class="toolbar">
		<form method="GET" class="grow" role="search">
			<label class="sr-only" for="ub-filter">{t.person.searchLabel}</label>
			<input id="ub-filter" name="busca" type="search" placeholder={t.person.searchPlaceholder} value={q} maxlength="64" autocomplete="off" spellcheck="false" />
		</form>
		{#if self !== null && !isSelf && !disabled}
			<button class="btn primary" type="button" onclick={() => { picked = null; roles = null; addOpen = true; }}><Icon name="plus" size={16} /> {t.addBook}</button>
		{/if}
	</div>
	<div class="table-card">
		{#if books.items.length === 0}
			<EmptyState icon="vault" title={q ? t.person.emptySearchTitle : t.person.emptyTitle} description={q ? undefined : t.person.emptyDesc}>
				{#if q}<a class="btn small" href="/usuarios/{user.id}">{t.person.clear}</a>{/if}
			</EmptyState>
		{:else}
			<table class="table">
				<thead>
					<tr>
						<th scope="col">{t.book}</th>
						<th scope="col">{t.person.direct}</th>
						<th scope="col">{t.person.via}</th>
						<th scope="col">{t.person.level}</th>
						<th scope="col"><span class="sr-only">{t.actions}</span></th>
					</tr>
				</thead>
				<tbody>
					{#each books.items as b (b.vault.id)}
						{@const may = can(b)}
						<tr data-copy={b.vault.id} data-own-keys data-testid="user-book-row">
							<td class="primary">
								<a class="row-link" href="/cofres/{b.vault.id}"><span><span class="mono">{b.vault.slug}</span>{#if b.vault.name}<span class="sub">{b.vault.name}</span>{/if}</span></a>
								{#if b.owner}<StatePill state="owner" label={t.pills.owner} />{/if}
							</td>
							<td data-label={t.person.direct}>{#if b.direct}{b.direct.name}{:else}<span class="muted">—</span>{/if}</td>
							<td data-label={t.person.via}>
								{#each b.groups as g, n (n)}
									<span class="via"><a href="/grupos/{g.group.id}">{g.inherited ? fmt(t.inherited, { name: g.group.name }) : g.group.name}</a> <span class="muted">{g.role.name}</span></span>
								{/each}
								{#if b.org}<span class="via">{t.org} <span class="muted">{b.org.name}</span></span>{/if}
								{#if b.groups.length === 0 && !b.org}<span class="muted">—</span>{/if}
							</td>
							<td data-label={t.person.level}>
								{t.levels[b.level]}
								{#if b.ceilings.length > 0}<span class="sub">{fmt(t.ceilings, { list: b.ceilings.map((c) => ceilings[c] ?? c).join(', ') })}</span>{/if}
							</td>
							<td class="actions">
								{#if b.unmanaged}
									<span class="why">{t.notes[b.unmanaged]}</span>
								{/if}
								{#if may.set}
									<button class="btn small" type="button" data-key="r" data-opens-confirm
										onclick={() => { book = b; void loadRoles(b.vault.id); roleOpen = true; }}>{b.direct ? t.change : t.give}</button>
								{/if}
								{#if may.remove}
									<button class="btn small danger" type="button" data-key="d" data-opens-confirm onclick={() => { book = b; removeOpen = true; }}>{t.remove}</button>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</div>
	<Pager next={books.next} label={t.person.pager} />
</section>

<RoleDialog bind:open={addOpen} title={fmt(t.dialog.addBook, { name: user.username })} action="?/bookRole" confirmLabel={t.dialog.addConfirm}
	roles={picked ? roles : []} ready={picked !== null} note={t.dialog.effect}>
	{#if addOpen}<Lookup source="/lookup/books" name="vault" label={t.picker.book} hint={t.picker.bookHint} bind:picked block={blockBook} />{/if}
</RoleDialog>
{#if book}
	<RoleDialog bind:open={roleOpen} title={fmt(book.direct ? t.dialog.change : t.dialog.give, { name: user.username, book: book.vault.slug })}
		action="?/bookRole" fields={{ vault: book.vault.id }} confirmLabel={book.direct ? t.dialog.changeConfirm : t.dialog.giveConfirm}
		{roles} current={book.direct?.id ?? null} {disabled} note={t.dialog.effect} />
	<ConfirmDialog bind:open={removeOpen} title={isSelf ? fmt(t.removal.selfTitle, { book: book.vault.slug }) : fmt(t.removal.title, { name: user.username, book: book.vault.slug })}
		action="?/bookRemove" fields={{ vault: book.vault.id }} confirmLabel={t.remove} danger>
		{@const via = remainingVia(book, t.org)}
		{#if via.length > 0}
			<p class="banner warn">{fmt(t.removal.stays, { via: via.join(', ') })}</p>
		{:else}
			<p>{t.removal.loses}</p>
		{/if}
	</ConfirmDialog>
{/if}

<style>
	.via {
		display: block;
	}
	.sub {
		display: block;
		font-size: 0.82rem;
		font-weight: 400;
		color: var(--color-text-dim);
	}
	.why {
		display: inline-block;
		max-width: 18rem;
		white-space: normal;
		text-align: left;
		font-size: 0.82rem;
		color: var(--color-text-dim);
	}
</style>
