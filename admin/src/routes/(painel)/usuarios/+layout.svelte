<script lang="ts">
	import { page } from '$app/state';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import Disc from '#lib/components/Disc.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import FilterMenu from '#lib/components/FilterMenu.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import PaneList from '#lib/components/PaneList.svelte';
	import PaneRow from '#lib/components/PaneRow.svelte';
	import PaneSearch from '#lib/components/PaneSearch.svelte';
	import PasswordChoice from '#lib/components/PasswordChoice.svelte';
	import SecretDialog from '#lib/components/SecretDialog.svelte';
	import Split from '#lib/components/Split.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
	import { fmt } from '#lib/i18n/format.ts';
	import { parts } from '#lib/i18n/slots.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import { passwordReady, usernameProblem } from '#lib/rules.ts';
	import { besideHref, listQuery, withQuery } from '#lib/panes.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	const i = i18n();
	const t = $derived(i.t.users);
	const f = $derived(i.f);

	const people = $derived(data.people);
	const deleted = $derived(typeof page.data.deleted === 'string' ? page.data.deleted : null);

	let creating = $state(false);
	// The overview of a new server leads straight to the form.
	const asked = $derived(page.data.create === true);
	$effect(() => {
		if (asked) creating = true;
	});
	let username = $state('');
	let displayName = $state('');
	let mode = $state<'gerar' | 'definir'>('gerar');
	let password = $state('');
	let repeat = $state('');
	let result = $state<{ id: string; username: string; generated: string | null } | null>(null);
	let resultOpen = $state(false);

	const nameProblem = $derived(username ? usernameProblem(username, i.t) : null);
	const ready = $derived(!!username && !nameProblem && passwordReady(mode, password, repeat));

	$effect(() => {
		if (!creating) {
			username = '';
			displayName = '';
			password = '';
			repeat = '';
			mode = 'gerar';
		}
	});

	const filters = [
		{ value: null, key: 'all' },
		{ value: 'active', key: 'active' },
		{ value: 'locked', key: 'locked' },
		{ value: 'disabled', key: 'disabled' }
	] as const;

	const stateHref = (state: string | null) => withQuery('/usuarios', listQuery({ busca: people.q, estado: state }));
	const filtered = $derived(!!people.q || !!people.state);
</script>

<Split root="/usuarios" id="people-list" title={t.title} failed={people.failed} count={people.failed || filtered || people.query ? undefined : `${people.items.length}${people.next ? '+' : ''}`}>
	{#snippet action()}
		<button class="btn small" type="button" data-key="a" data-opens-confirm onclick={() => (creating = true)}><Icon name="plus" size={14} />{t.newUser}</button>
	{/snippet}
	{#snippet list()}
		{#if deleted}
			<div class="banner ok" role="status"><Icon name="check" /><p>{fmt(t.deleted, { name: deleted })}</p></div>
		{/if}
		<PaneSearch root="/usuarios" q={people.q} label={t.searchLabel} placeholder={t.searchPlaceholder} keep={{ estado: people.state }}>
			<FilterMenu label={t.filterBy} options={filters.map((x) => ({ label: t.filters[x.key], href: stateHref(x.value), on: people.state === x.value }))} />
		</PaneSearch>
		{#if people.items.length === 0}
			<EmptyState title={filtered ? t.empty.filteredTitle : t.empty.noneTitle}
				description={filtered ? t.empty.filteredDesc : t.empty.noneDesc}>
				{#if filtered}<a class="btn small" href="/usuarios">{t.empty.clear}</a>{/if}
			</EmptyState>
		{:else}
			<PaneList cols={[t.cols.user, t.cols.lastSeen]}>
				{#each people.items as u (u.id)}
					{@const seen = u.lastSeenAt ?? u.lastLoginAt}
					<PaneRow path="/usuarios/{u.id}" query={people.query} id={u.id} off={u.state === 'disabled'} valueTitle={f.formatDateTime(seen)}>
						{#snippet icon()}{#if u.state === 'locked'}<Disc icon="lock" tone="warn" />{:else}<Disc name={u.displayName || u.username} />{/if}{/snippet}
						{u.displayName || u.username}
						{#snippet value()}{#if u.state !== 'active'}<StatePill state={u.state} />{:else}{seen ? f.formatRelative(seen) : t.neverIn}{/if}{/snippet}
					</PaneRow>
				{/each}
			</PaneList>
		{/if}
		<Pager next={people.next} label={t.pagerLabel} at={{ path: '/usuarios', query: people.query }} />
	{/snippet}
	{@render children()}
</Split>

<ConfirmDialog bind:open={creating} title={t.create.title} action="/usuarios?/create" confirmLabel={t.create.confirm} {ready} quiet
	onsuccess={(d) => {
		const c = d?.created as { id: string; username: string } | undefined;
		if (c) {
			result = { ...c, generated: typeof d?.generated === 'string' ? d.generated : null };
			resultOpen = true;
		}
	}}>
	<div class="field">
		<label for="nu-username">{t.create.username}</label>
		<input id="nu-username" name="username" type="text" required minlength="3" maxlength="32" bind:value={username}
			autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="nu-username-hint"
			aria-invalid={nameProblem ? 'true' : undefined} />
		<span class="hint" id="nu-username-hint">{nameProblem ?? t.create.usernameHint}</span>
	</div>
	<div class="field">
		<label for="nu-display">{t.create.display} <span class="muted">{t.create.optional}</span></label>
		<input id="nu-display" name="display_name" type="text" maxlength="80" autocomplete="off" bind:value={displayName} />
	</div>
	<PasswordChoice bind:mode bind:password bind:repeat />
	<p class="hint">{t.create.note}</p>
</ConfirmDialog>

<SecretDialog bind:open={resultOpen} title={t.create.doneTitle} secret={result?.generated ?? null}>
	{#if result}
		<p>
			{#each parts(result.generated ? t.create.doneGenerated : t.create.doneOwn) as part, k (k)}{#if 'text' in part}{part.text}{:else}<a href={besideHref(`/usuarios/${result.id}`, people.query)}><strong>{result.username}</strong></a>{/if}{/each}
		</p>
	{/if}
</SecretDialog>
