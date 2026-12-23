<script lang="ts">
	// Who signed in with a provider and has no account. A line opens in place: what the provider said, and what to do about it.
	import { tick } from 'svelte';
	import { page } from '$app/state';
	import type { AccessRequest, RequestState } from '#lib/access-requests.ts';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import Effects from '#lib/components/Effects.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Facts from '#lib/components/Facts.svelte';
	import FilterMenu from '#lib/components/FilterMenu.svelte';
	import GroupChecks from '#lib/components/GroupChecks.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Lookup from '#lib/components/Lookup.svelte';
	import Options from '#lib/components/Options.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Pager from '#lib/components/Pager.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import ProviderMark from '#lib/components/ProviderMark.svelte';
	import Row, { type RowAction } from '#lib/components/Row.svelte';
	import Rows from '#lib/components/Rows.svelte';
	import StepUpForm from '#lib/components/StepUpForm.svelte';
	import { fmt } from '#lib/i18n/format.ts';
	import { i18n } from '#lib/i18n/use.ts';
	import type { LookupItem } from '#lib/members.ts';
	import { lineHref, openedIn, plainClick } from '#lib/opened.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const i = i18n();
	const t = $derived(i.t.requests);
	const f = $derived(i.f);

	type Form = 'create' | 'link';
	let opened = $state(openedIn(page.url));
	let form = $state<Form | null>(null);
	let part = $state<HTMLElement>();
	let invalidField = $state<string | null>(null);
	/** Whom the login is linked to: a candidate, or `other` and the one found. */
	let choice = $state('');
	let picked = $state<LookupItem | null>(null);
	let linked = $state<{ username: string; expiresAt: string } | null>(null);
	let target = $state<AccessRequest | null>(null);
	let ask = $state<'block' | 'unblock' | 'forget'>('block');
	let asking = $state(false);

	const who = (r: AccessRequest) => r.name || r.email || r.username || t.noName;
	/** The same inside a sentence, where there is no <bdi>: isolated, so its direction moves none of our words. */
	const apart = (r: AccessRequest) => String.fromCharCode(0x2068) + who(r) + String.fromCharCode(0x2069);
	const SLUG: Record<RequestState, string | null> = { pending: null, linking: 'confirmacao', blocked: 'bloqueados' };
	function href(state: RequestState, provider: string | null): string {
		const q = new URLSearchParams();
		if (SLUG[state]) q.set('situacao', SLUG[state]!);
		if (provider) q.set('provedor', provider);
		if (data.q) q.set('busca', data.q);
		const s = q.toString();
		return s ? `/pedidos?${s}` : '/pedidos';
	}

	function toggle(e: MouseEvent, r: AccessRequest, isOpen: boolean) {
		if (!plainClick(e)) return;
		e.preventDefault();
		form = null;
		opened = isOpen ? null : r.id;
	}
	async function start(r: AccessRequest, what: Form) {
		opened = r.id;
		form = what;
		invalidField = null;
		choice = r.candidates[0]?.id ?? 'other';
		picked = null;
		await tick();
		part?.querySelector<HTMLElement>('form input:checked, form input:not([type="hidden"])')?.focus();
	}
	/** One step back: the form, then the line. The keys stay where they were. */
	function back() {
		const id = opened;
		if (form) form = null;
		else opened = null;
		document.querySelector<HTMLElement>(`[data-line="${id}"]`)?.focus();
	}
	function onkeydown(e: KeyboardEvent) {
		if (e.key !== 'Escape' || e.defaultPrevented) return;
		e.preventDefault();
		back();
	}
	function confirm(r: AccessRequest, what: typeof ask) {
		target = r;
		ask = what;
		asking = true;
	}
	function actionsOf(r: AccessRequest): RowAction[] {
		const forget: RowAction = { label: t.do.forget, key: 'd', danger: true, run: () => confirm(r, 'forget') };
		if (r.state === 'pending') {
			return [
				{ label: t.do.create, key: 'e', run: () => void start(r, 'create') },
				{ label: t.do.link, key: 'u', run: () => void start(r, 'link') },
				{ label: t.do.block, key: 'r', run: () => confirm(r, 'block') },
				forget
			];
		}
		return r.state === 'blocked' ? [{ label: t.do.unblock, key: 'u', run: () => confirm(r, 'unblock') }, forget] : [];
	}
	const factsOf = (r: AccessRequest) => [
		{ label: t.facts.email, value: r.email || t.facts.none, note: r.email && !r.emailVerified ? `(${t.unverified})` : undefined, warn: !!r.email && !r.emailVerified },
		{ label: t.facts.domain, value: r.domain || t.facts.none },
		{ label: t.facts.provider, value: r.provider.name },
		...(r.subject ? [{ label: t.facts.subject, value: fmt(t.facts.subjectEnds, { last: r.subject.replace(/^[….*]+/, '') }) }] : []),
		{ label: t.facts.first, value: f.formatDateTime(r.firstSeenAt) },
		{ label: t.facts.last, value: f.formatDateTime(r.lastSeenAt) }
	];
	const chosenName = (r: AccessRequest) => r.candidates.find((c) => c.id === choice)?.username ?? picked?.title ?? '';
	const items = $derived(data.page?.items ?? []);
	const filtered = $derived(data.q !== '' || data.provider !== null);
</script>

<svelte:head>
	<title>{t.title} · {i.t.common.brand.pageTitle}</title>
</svelte:head>

<PageHeader title={t.title} subtitle={t.subtitle} />

{#if !data.page}
	<EmptyState title={t.unavailable.title} description={t.unavailable.desc} />
{:else}
	{#if linked}
		<div class="banner info" role="status" data-testid="linked">
			<Icon name="info" />
			<div>
				<p>{fmt(t.link.done, { user: linked.username, date: linked.expiresAt ? f.formatDate(linked.expiresAt) : '—' })}</p>
				{#if data.state !== 'linking'}<a href={href('linking', null)}>{t.link.see}</a>{/if}
			</div>
		</div>
	{/if}
	<div class="toolbar">
		<form method="GET" action="/pedidos" class="search grow" role="search">
			{#if SLUG[data.state]}<input type="hidden" name="situacao" value={SLUG[data.state]} />{/if}
			{#if data.provider}<input type="hidden" name="provedor" value={data.provider} />{/if}
			<label class="sr-only" for="request-search">{t.searchLabel}</label>
			<span class="search-icon"><Icon name="search" size={16} /></span>
			<input id="request-search" name="busca" type="search" placeholder={t.searchPlaceholder} value={data.q} maxlength="64" autocomplete="off" spellcheck="false" />
		</form>
		<FilterMenu label={t.filterBy} options={(['pending', 'linking', 'blocked'] as const).map((s) => ({ label: t.states[s], href: href(s, data.provider), on: data.state === s }))} />
		{#if data.providers.length > 1}
			<FilterMenu label={t.provider} options={[{ label: t.allProviders, href: href(data.state, null), on: data.provider === null }, ...data.providers.map((p) => ({ label: p.name, href: href(data.state, p.id), on: data.provider === p.id }))]} />
		{/if}
	</div>

	<Panel id="request-list" title={t.states[data.state]} count={data.state === 'pending' && !filtered ? data.page.pendingTotal || undefined : items.length ? `${items.length}${data.page.next ? '+' : ''}` : undefined}>
		{#if items.length === 0}
			<p>{filtered ? t.empty.search : t.empty[data.state]}{#if filtered}{' '}<a href={`/pedidos${SLUG[data.state] ? `?situacao=${SLUG[data.state]}` : ''}`}>{t.clear}</a>{/if}</p>
		{:else}
			<Rows shape="say">
				{#each items as r (r.id)}
					{@const isOpen = opened === r.id}
					<Row opens label={who(r)} about={r.link ? fmt(t.last, { when: f.formatDateTime(r.lastSeenAt) }) : ''} data-copy={r.email || r.id} actions={actionsOf(r)}>
						{#snippet icon()}<span class="glyph"><ProviderMark name={r.provider.icon} /></span>{/snippet}
						<a class="row-link row-open" href={lineHref(page.url, r.id, isOpen)} data-open data-line={r.id} aria-expanded={isOpen} aria-controls={isOpen ? `line-${r.id}` : undefined} onclick={(e) => toggle(e, r, isOpen)}><bdi>{who(r)}</bdi></a>
						<span class="sub line"><span class="sr-only">{r.provider.name} · </span>{#if r.email && r.email !== who(r)}<bdi>{r.email}</bdi>{' · '}{/if}{#if r.email && !r.emailVerified}<span class="warn">{t.unverified}</span>{' · '}{/if}{#if r.link}{fmt(t.waitingFor, { user: r.link.user.username })} {fmt(t.until, { date: f.formatDate(r.link.expiresAt) })}{:else}{f.plural(t.tries, r.attempts)}, <span title={f.formatDateTime(r.lastSeenAt)}>{fmt(t.last, { when: f.formatRelative(r.lastSeenAt) })}</span>{/if}</span>
					</Row>
					{#if isOpen}
						<tr data-part>
							<td colspan="2">
								<!-- svelte-ignore a11y_no_static_element_interactions -->
								<div class="detail" id="line-{r.id}" bind:this={part} {onkeydown}>
									<Facts items={factsOf(r)} />
									{#if r.state === 'pending' && r.email && !r.emailVerified}<p class="hint">{t.unverifiedNote}</p>{/if}
									{#if form === null}
										{#if actionsOf(r).length}<div class="row">{#each actionsOf(r) as a (a.label)}<button class="btn small" class:danger={a.danger} type="button" data-opens-confirm onclick={a.run}>{a.label}</button>{/each}</div>{/if}
									{:else}
										{#key form}
											<div class="form">
												<h3>{fmt(form === 'create' ? t.create.title : t.link.title, { who: apart(r) })}</h3>
												{#if form === 'create'}
													<StepUpForm action="?/approve" label={t.do.create} submitLabel={t.do.create} bind:invalidField>
														<input type="hidden" name="request" value={r.id} />
														<input type="hidden" name="suggested" value={r.username} />
														<div class="field">
															<label for="request-username">{t.create.username}</label>
															<input id="request-username" name="username" type="text" defaultValue={r.username} required maxlength="32" autocomplete="off" autocapitalize="off" spellcheck="false"
																aria-describedby="request-username-hint" aria-invalid={invalidField === 'username' ? 'true' : undefined} />
															<span class="hint" id="request-username-hint">{t.create.usernameHint}</span>
														</div>
														<GroupChecks groups={data.groups} label={t.create.groups} hint={t.create.groupsHint} />
														<Effects items={[t.create.effect]} />
													</StepUpForm>
												{:else}
													<StepUpForm action="?/link" label={t.do.link} submitLabel={t.do.link} bind:invalidField ready={choice !== 'other' || picked !== null}
														onsuccess={(d) => (linked = (d?.linked as typeof linked) ?? null)}>
														<input type="hidden" name="request" value={r.id} />
														{#if r.candidates.length > 0}
															<Options name="user" label={t.link.who} bind:value={choice} options={[
																...r.candidates.map((c) => ({ value: c.id, label: c.name ? `${c.name} (@${c.username})` : `@${c.username}`, about: t.link.same })),
																{ value: 'other', label: t.link.someone }
															]} />
														{/if}
														{#if choice === 'other'}<Lookup source="/lookup/people" name="other" label={t.link.search} hint={t.link.searchHint} bind:picked />{/if}
														<Effects live items={[{ warn: fmt(t.link.effects.confirm, { user: chosenName(r) || t.link.effects.someone }) }, t.link.effects.sessions, t.link.effects.until]} />
													</StepUpForm>
												{/if}
											</div>
										{/key}
									{/if}
								</div>
							</td>
						</tr>
					{/if}
				{/each}
			</Rows>
		{/if}
		<Pager next={data.page.next} label={t.pager} />
	</Panel>
{/if}

{#if target && ask === 'block'}
	<ConfirmDialog bind:open={asking} title={fmt(t.blockDialog.title, { who: apart(target) })} action="?/block" fields={{ request: target.id }} confirmLabel={t.do.block} danger
		effects={[{ warn: t.blockDialog.refused }, t.blockDialog.wins]} />
{:else if target && ask === 'unblock'}
	<ConfirmDialog bind:open={asking} title={fmt(t.unblockDialog.title, { who: apart(target) })} action="?/unblock" fields={{ request: target.id }} confirmLabel={t.do.unblock}>
		<p>{t.unblockDialog.body}</p>
	</ConfirmDialog>
{:else if target}
	<ConfirmDialog bind:open={asking} title={fmt(t.forgetDialog.title, { who: apart(target) })} action="?/forget" fields={{ request: target.id }} confirmLabel={t.do.forget} danger>
		<p>{t.forgetDialog.body}</p>
		{#if target.state === 'blocked'}<p>{t.forgetDialog.blocked}</p>{/if}
	</ConfirmDialog>
{/if}

<style>
	.warn {
		color: var(--color-warning);
	}
	/* The facts keep the columns of the panel. */
	.detail {
		margin-inline: calc(var(--inset) * -1);
		scroll-margin-top: 130px;
	}
	.detail > :is(p, .row, .form) {
		margin: 8px var(--inset);
	}
	h3 {
		margin: 14px 0 10px;
		font-size: 13.5px;
		font-weight: 640;
	}
	.form :global(.field) {
		max-width: 340px;
	}
</style>
