<script lang="ts">
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import Disc from '#lib/components/Disc.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Named from '#lib/components/Named.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import PasswordChoice from '#lib/components/PasswordChoice.svelte';
	import SecretDialog from '#lib/components/SecretDialog.svelte';
	import StatePill from '#lib/components/StatePill.svelte';
	import { fmt } from '#lib/i18n/format.ts';
	import { parts } from '#lib/i18n/slots.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import { passwordReady, usernameProblem } from '#lib/rules.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.users);
	const f = $derived(i.f);

	// The overview of a new server leads straight to the form.
	// svelte-ignore state_referenced_locally
	let creating = $state(data.create);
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

	function stateHref(value: string | null): string {
		const q = new URLSearchParams();
		if (data.q) q.set('busca', data.q);
		if (value) q.set('estado', value);
		const s = q.toString();
		return s ? `/usuarios?${s}` : '/usuarios';
	}

	const filtered = $derived(!!data.q || !!data.state);
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader title={t.title} subtitle={t.subtitle}>
	{#snippet actions()}
		<button class="btn" type="button" data-key="a" data-opens-confirm onclick={() => (creating = true)}>
			{t.newUser} <kbd aria-hidden="true">a</kbd>
		</button>
	{/snippet}
</PageHeader>

{#if data.deleted}
	<div class="banner ok" role="status"><Icon name="check" /><p>{fmt(t.deleted, { name: data.deleted })}</p></div>
{/if}

<div class="toolbar">
	<form method="GET" class="search grow" role="search">
		{#if data.state}<input type="hidden" name="estado" value={data.state} />{/if}
		<label class="sr-only" for="busca">{t.searchLabel}</label>
		<span class="search-icon"><Icon name="search" size={16} /></span>
		<input id="busca" name="busca" type="search" placeholder={t.searchPlaceholder} value={data.q}
			maxlength="64" autocomplete="off" spellcheck="false" />
	</form>
	<nav class="segmented" aria-label={t.filterBy}>
		{#each filters as flt (flt.key)}
			<a href={stateHref(flt.value)} aria-current={data.state === flt.value ? 'true' : undefined}>{t.filters[flt.key]}</a>
		{/each}
	</nav>
</div>

<div class="table-card">
	{#if data.items.length === 0}
		<EmptyState title={filtered ? t.empty.filteredTitle : t.empty.noneTitle}
			description={filtered ? t.empty.filteredDesc : t.empty.noneDesc}>
			{#if filtered}<a class="btn small" href="/usuarios">{t.empty.clear}</a>{/if}
		</EmptyState>
	{:else}
		<div class="table-scroll">
			<table class="table lines">
				<thead class="sr-only">
					<tr><th scope="col">{t.cols.user}</th><th scope="col">{t.cols.vaults}</th><th scope="col">{t.cols.lastSeen}</th></tr>
				</thead>
				<tbody>
					{#each data.items as u (u.id)}
						{@const seen = u.lastSeenAt ?? u.lastLoginAt}
						<tr data-copy={u.id} class:dim={u.state === 'disabled'}>
							<td class="primary">
								<span class="said">
									{#if u.state === 'locked'}<Disc icon="lock" tone="warn" />{:else}<Disc name={u.displayName || u.username} off={u.state === 'disabled'} />{/if}
									<span>
										<a class="row-link" href="/usuarios/{u.id}"><Named name={u.displayName} id={u.username} person /></a>
										{#if u.serverAdmin}<span class="muted role">{t.serverAdmin}</span>{/if}
									</span>
								</span>
							</td>
							<td class="books muted">{f.plural(t.books, u.vaults)}</td>
							<td class="end muted" title={f.formatDateTime(seen)}>
								{#if u.state !== 'active'}<StatePill state={u.state} />{:else}{seen ? f.formatRelative(seen) : t.neverIn}{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</div>
<Pager next={data.next} label={t.pagerLabel} />

<ConfirmDialog bind:open={creating} title={t.create.title} action="?/create" confirmLabel={t.create.confirm} {ready} quiet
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
			{#each parts(result.generated ? t.create.doneGenerated : t.create.doneOwn) as part, k (k)}{#if 'text' in part}{part.text}{:else}<a href="/usuarios/{result.id}"><strong>{result.username}</strong></a>{/if}{/each}
		</p>
	{/if}
</SecretDialog>

<style>
	.role {
		margin-left: 6px;
		font-weight: 400;
	}
	.end {
		text-align: right;
		white-space: nowrap;
	}
	@media (max-width: 719px) {
		.books {
			display: none;
		}
	}
	@media (min-width: 720px) {
		.books {
			width: 130px;
		}
		.end {
			width: 130px;
		}
	}
</style>
